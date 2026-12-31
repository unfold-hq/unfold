import { readFileSync } from 'node:fs';
import { isPloegRelease } from './ploeg-features.ts';

export type PloegContractRequirement = { contract: string; version: number };
export type PloegServedContract = { name: string; versions: number[] };
/** What a Ploeg says it serves at `GET /api/v1/operator/version`; `legacy` marks a Ploeg that predates that route. */
export type PloegServed = { ploeg: string | null; contracts: PloegServedContract[]; legacy: boolean };
export type PloegCompatibility =
  | { state: 'unchecked' }
  | { state: 'compatible'; ploeg: string | null; checkedAt: string }
  | { state: 'incompatible'; unfold: string; ploeg: string | null; missing: PloegContractRequirement[]; served: PloegServedContract[]; checkedAt: string; message: string };
/** Where Unfold reads whether it may send a call to Ploeg; `PloegCompatibilityMonitor` is the one source. */
export type PloegContractGate = { readonly status: PloegCompatibility };
/** The release the connected Ploeg says it is; undefined while it has not answered, and for a development build, which names none. */
export function connectedRelease(gate: PloegContractGate | undefined): string | undefined {
  const version = gate && 'ploeg' in gate.status ? gate.status.ploeg : null;
  return version && isPloegRelease(version) ? version : undefined;
}
/** Why a Ploeg gave no answer when Unfold last asked, and since when. */
export type PloegSilence = { code: string; message: string; since: string };
/** The least time between two looks at a Ploeg that gave no answer. */
const lookAgainMs = 10_000;
type LogLine = { level: 'info' | 'warn' | 'error'; event: string; message: string } & Record<string, unknown>;

/** The expectation set Unfold records for Ploeg's CI; Ploeg keeps it at `docs/contracts/consumers/unfold/<line>.json` (system ADR-0044). */
export const ploegExpectationsUrl = new URL('./ploeg-expectations.json', import.meta.url);
const expectations = JSON.parse(readFileSync(ploegExpectationsUrl, 'utf8')) as { line: string; requires: PloegContractRequirement[] };

/** The contract majors this Unfold requires of the Ploeg it talks to. */
export const ploegRequirements: readonly PloegContractRequirement[] = Object.freeze(expectations.requires.map(requirement => Object.freeze({ ...requirement })));

/** What a Ploeg without the version route serves: major 1 of every contract, because it predates every major 2 (Ploeg ADR-0147). */
export function legacyServed(required: readonly PloegContractRequirement[] = ploegRequirements): PloegServed {
  return { ploeg: null, legacy: true, contracts: required.map(requirement => ({ name: requirement.contract, versions: [1] })) };
}

/** The required contract majors the Ploeg does not serve. */
export function missingContracts(served: PloegServed, required: readonly PloegContractRequirement[] = ploegRequirements): PloegContractRequirement[] {
  return required.filter(requirement => !served.contracts.some(contract => contract.name === requirement.contract && contract.versions.includes(requirement.version)));
}

const named = (contract: string, versions: number[]) => versions.map(version => `${contract} v${version}`).join(', ');

/** The sentence an operator reads when the Ploeg does not serve what this Unfold requires. */
export function incompatibleMessage(unfoldVersion: string, served: PloegServed, missing: PloegContractRequirement[]): string {
  const offered = missing.map(requirement => { const contract = served.contracts.find(each => each.name === requirement.contract); return contract ? named(contract.name, contract.versions) : `no ${requirement.contract}`; }).join('; ');
  return `Unfold ${unfoldVersion} requires Ploeg contract ${missing.map(requirement => named(requirement.contract, [requirement.version])).join(', ')}, but this Ploeg (${served.ploeg ?? 'a release without the version route'}) serves ${offered}. Upgrade Unfold, or run a Ploeg release that serves it.`;
}

const writeLog = (line: LogLine) => (line.level === 'info' ? console.log : console.error)(JSON.stringify(line));

/**
 * Asks Ploeg which contract majors it serves, at start and then on an interval, and keeps the answer.
 * While a required major is missing, Unfold stays ready and refuses every call to Ploeg before it is sent (system ADR-0044);
 * a Ploeg that cannot be reached keeps the last answer, because an outage is not an incompatibility.
 */
export class PloegCompatibilityMonitor implements PloegContractGate {
  private current: PloegCompatibility = { state: 'unchecked' };
  private timer: NodeJS.Timeout | undefined;
  private quiet: PloegSilence | undefined;
  private looked = -Infinity;
  private looking: Promise<PloegCompatibility> | undefined;
  private readonly probe: () => Promise<PloegServed>;
  private readonly unfoldVersion: string;
  private readonly log: (line: LogLine) => void;
  constructor(probe: () => Promise<PloegServed>, unfoldVersion: string, log: (line: LogLine) => void = writeLog) { this.probe = probe; this.unfoldVersion = unfoldVersion; this.log = log; }
  get status(): PloegCompatibility { return this.current; }
  /** Why this Ploeg did not answer the last look; undefined while it answers or was never asked. */
  get silence(): PloegSilence | undefined { return this.quiet; }
  /** Looks again unless it just did, and does not wait for the answer: for a caller that sees this Ploeg fail or stay silent. */
  lookAgain(): void { if (!this.looking && performance.now() - this.looked >= lookAgainMs) void this.check(); }
  /** Asks Ploeg now; callers at the same time share one question. */
  check(): Promise<PloegCompatibility> { return this.looking ??= this.look().finally(() => { this.looking = undefined; this.looked = performance.now(); }); }
  private async look(): Promise<PloegCompatibility> {
    let served: PloegServed;
    try { served = await this.probe(); }
    catch (error) {
      if (!this.quiet) this.log({ level: 'warn', event: 'ploeg.version_unreadable', message: `Unfold could not read which contracts Ploeg serves; it keeps its last answer (${this.current.state}). ${String((error as Error)?.message ?? error).slice(0, 200)}` });
      this.quiet = { code: String((error as { code?: unknown })?.code ?? 'ploeg_unavailable'), message: String((error as Error)?.message ?? error).slice(0, 300), since: this.quiet?.since ?? new Date().toISOString() };
      return this.current;
    }
    this.quiet = undefined;
    const missing = missingContracts(served);
    const checkedAt = new Date().toISOString();
    const next: PloegCompatibility = missing.length ? { state: 'incompatible', unfold: this.unfoldVersion, ploeg: served.ploeg, missing, served: served.contracts, checkedAt, message: incompatibleMessage(this.unfoldVersion, served, missing) } : { state: 'compatible', ploeg: served.ploeg, checkedAt };
    if (next.state === 'incompatible' && (this.current.state !== 'incompatible' || this.current.message !== next.message)) this.log({ level: 'error', event: 'ploeg.contract_incompatible', ploeg: served.ploeg, unfold: this.unfoldVersion, required: ploegRequirements, served: served.contracts, message: next.message });
    if (next.state === 'compatible' && this.current.state !== 'compatible') this.log({ level: 'info', event: 'ploeg.contract_compatible', ploeg: served.ploeg, unfold: this.unfoldVersion, legacy: served.legacy, message: served.legacy ? 'Ploeg predates the version route; it serves major 1 of every contract, which this Unfold requires.' : 'Ploeg serves every contract major this Unfold requires.' });
    this.current = next;
    return next;
  }
  start(intervalMs = 60_000): void {
    if (this.timer) return;
    void this.check();
    this.timer = setInterval(() => { void this.check(); }, intervalMs).unref();
  }
  stop(): void { clearInterval(this.timer); this.timer = undefined; }
}
