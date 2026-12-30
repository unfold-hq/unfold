import { isDeepStrictEqual } from 'node:util';
import type { AppConfig } from './types.ts';
import type { Store } from './store.ts';
import { PloegClient } from './ploeg.ts';
import { PloegFleet } from './ploeg-fleet.ts';
import { PloegPlaces } from './ploeg-places.ts';
import { PloegCompatibilityMonitor, type PloegCompatibility, type PloegContractGate } from './ploeg-compatibility.ts';
import { featuresAfter, isPloegRelease } from './ploeg-features.ts';
import { configuredPloegs, together, type NamedPloeg, type PloegSettings } from './ploeg-settings.ts';
import { StoredPloegs } from './ploeg-store.ts';

/** A Ploeg Unfold is connected to: its settings, its place, and what it answered last. `token` is there for one connected on the screen. */
export type PloegLink = { readonly id: string; readonly name: string; readonly place: number; readonly settings: PloegSettings; readonly token?: () => string | undefined; readonly monitor: PloegCompatibilityMonitor; /** Asks this Ploeg alone, for no person. */ readonly probe: PloegClient };
/** What an administrator reads about one connected Ploeg. */
export type PloegStatus = {
  id: string; name: string; url: string;
  /** What people put before the number of its work; the first one connected has none. */ number: number;
  /** Where it was connected: in the settings of the installation, or on the screen, where it can be changed too. */ managed: 'settings' | 'screen';
  /** The Teams everybody may use. */ sharedTeams: string[];
  state: 'unchecked' | 'working' | 'incompatible' | 'refused' | 'unreachable';
  release: string | null; checkedAt: string | null; message: string | null; since: string | null;
  /** What this Ploeg is too old for. */ missing: { name: string; since: string }[];
  /** Teams another Ploeg has too, which Unfold leaves out here. */ hiddenTeams: string[];
};

type Log = ConstructorParameters<typeof PloegCompatibilityMonitor>[2];

/**
 * The Ploegs this Unfold is connected to: none, one or several, each of its own release and each answering or not
 * (system ADR-0074). It watches every one of them and gives each part of Unfold a client that asks them as one.
 */
export class Ploegs implements PloegContractGate {
  private readonly config: AppConfig;
  private readonly configured: readonly NamedPloeg[];
  private readonly places: PloegPlaces;
  private readonly stored: StoredPloegs;
  private readonly unfoldVersion: string;
  private readonly log: NonNullable<Log>;
  private readonly fleets: PloegFleet[] = [];
  private readonly listeners: (() => void)[] = [];
  private held: readonly PloegLink[] = [];
  private everyMs: number | undefined;
  private started = false;
  constructor(config: AppConfig, store: Pick<Store, 'db' | 'setSecret' | 'getSecret' | 'deleteSecret'>, unfoldVersion: string, log: NonNullable<Log> = write) {
    this.config = config; this.unfoldVersion = unfoldVersion; this.log = log;
    this.configured = configuredPloegs(config).filter(ploeg => !ploeg.stored);
    this.places = new PloegPlaces(store.db);
    this.stored = new StoredPloegs(store);
    this.renew();
  }

  /** Takes over what the settings and the screen name now. A Ploeg of which nothing changed keeps its link, and with it all that was read from it. */
  private renew(): void {
    const saved = this.config.mode === 'demo' ? [] : this.stored.all().filter(ploeg => !this.configured.some(({ id, url }) => id === ploeg.id || url === ploeg.url));
    const named = [...this.configured, ...saved];
    if (!named.length && this.config.mode === 'demo') return;
    const places = this.places.of(named);
    const before = this.held;
    this.held = named.map(ploeg => {
      const place = places.get(ploeg.id)!;
      const known = before.find(link => link.id === ploeg.id && link.place === place);
      return known && isDeepStrictEqual({ id: known.id, name: known.name, ...known.settings }, ploeg) ? known : this.link(ploeg, place);
    }).sort((a, b) => a.place - b.place);
    for (const link of before) if (!this.held.includes(link)) link.monitor.stop();
    if (this.started) for (const { monitor } of this.held) monitor.start(this.everyMs);
    const settings = this.held.map(link => link.settings);
    this.config.ploegs = this.held.map(({ id, name, settings }) => ({ id, name, ...settings }));
    this.config.ploeg = together(settings);
    for (const listener of this.listeners) listener();
  }
  private link({ id, name, ...settings }: NamedPloeg, place: number): PloegLink {
    const token = settings.stored ? () => this.stored.token(id) : undefined;
    const probe = new PloegClient({ ...this.config, ploeg: settings }, undefined, { place, token });
    const monitor = new PloegCompatibilityMonitor(() => probe.served(), this.unfoldVersion, line => this.log(this.held.length > 1 ? { ...line, connection: id } : line));
    return { id, name, place, settings, monitor, probe, ...(token ? { token } : {}) };
  }

  /** Calls `listener` each time a Ploeg is connected, changed or disconnected while Unfold runs. */
  onChange(listener: () => void): void { this.listeners.push(listener); }

  /** Every connected Ploeg, the one that was connected first in front. */
  get links(): readonly PloegLink[] { return this.held; }
  /** The contract of the Ploeg that needs a person first: one Unfold cannot work with, otherwise the first. */
  get status(): PloegCompatibility { return this.held.map(link => link.monitor.status).find(status => status.state === 'incompatible') ?? this.held[0]?.monitor.status ?? { state: 'unchecked' }; }
  /** The release of the Ploeg a new connection goes to; undefined while it has not answered. */
  get release(): string | null { const status = this.held[0]?.monitor.status; return status && 'ploeg' in status ? status.ploeg : null; }

  /** A client that asks all of them as one. `adapt` changes what this client takes a Ploeg's settings to be. */
  fleet(adapt: (settings: PloegSettings) => PloegSettings = settings => settings): PloegFleet {
    const fleet = new PloegFleet(this.config, () => this.held, adapt);
    this.fleets.push(fleet);
    return fleet;
  }

  /** The Teams each of them has, by the id of the Ploeg; one that does not answer is left out. */
  async teamNames(): Promise<Map<string, string[]>> {
    const read = await Promise.all(this.held.map(async ({ id, probe }) => { try { return [[id, await probe.teamNames()] as const]; } catch { return []; } }));
    return new Map(read.flat());
  }

  /** What an administrator reads about each of them. */
  list(): PloegStatus[] {
    return this.held.map(({ id, name, place, settings, monitor }) => {
      const { status, silence } = monitor;
      const release = 'ploeg' in status ? status.ploeg : null;
      const state = silence ? silence.code === 'ploeg_credential_refused' || silence.code === 'ploeg_credential' ? 'refused' : 'unreachable' : status.state === 'compatible' ? 'working' : status.state;
      return {
        id, name, url: settings.url, number: place + 1, managed: settings.stored ? 'screen' : 'settings', sharedTeams: settings.sharedTeams ?? [], state, release, checkedAt: 'checkedAt' in status ? status.checkedAt : null,
        message: silence?.message ?? (status.state === 'incompatible' ? status.message : null), since: silence?.since ?? null,
        missing: release && isPloegRelease(release) ? featuresAfter(release).map(feature => ({ name: feature.name, since: feature.since })) : [],
        hiddenTeams: [...new Set(this.fleets.flatMap(fleet => fleet.hiddenTeams(id)))],
      };
    });
  }

  /** With several connected, the names of those whose work every list leaves out now, because they do not answer, refuse Unfold or do not fit. */
  away(): string[] { return this.held.length < 2 ? [] : this.held.filter(({ monitor }) => monitor.silence || monitor.status.state === 'incompatible').map(({ name }) => name); }

  /** The name of a new Ploeg as an id: the one that a Ploeg at this address had before, or a new one that no other Ploeg ever had. */
  private idFor(name: string, url: string): string { return this.places.idAt(url, this.held.map(link => link.id)) ?? this.places.newId(name); }
  /** Connects a Ploeg, and looks at once whether it answers. */
  async connect({ name, url, token, sharedTeams }: { name: string; url: string; token: string; sharedTeams: string[] }): Promise<string> {
    const id = this.idFor(name, url);
    this.stored.save({ id, name, url, sharedTeams }, token);
    this.renew();
    await this.look(id);
    return id;
  }
  /** Changes a Ploeg that was connected on the screen; without `token` it keeps the one it has. */
  async change(id: string, { name, url, token, sharedTeams }: { name: string; url: string; token?: string; sharedTeams: string[] }): Promise<void> {
    this.stored.save({ id, name, url, sharedTeams }, token);
    this.renew();
    await this.look(id);
  }
  /** Disconnects a Ploeg that was connected on the screen. Its work goes on there; Unfold forgets the token and no longer shows the work. */
  disconnect(id: string): void { this.stored.remove(id); this.renew(); }
  private async look(id: string): Promise<void> { await this.held.find(link => link.id === id)?.monitor.check(); }

  start(intervalMs?: number): void { this.started = true; this.everyMs = intervalMs; for (const { monitor } of this.held) monitor.start(intervalMs); }
  stop(): void { this.started = false; for (const { monitor } of this.held) monitor.stop(); }
  async check(): Promise<PloegCompatibility> { await Promise.all(this.held.map(link => link.monitor.check())); return this.status; }
}

const write: NonNullable<Log> = line => (line.level === 'info' ? console.log : console.error)(JSON.stringify(line));
