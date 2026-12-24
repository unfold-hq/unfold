import type { AddressInfo } from 'node:net';
import { createApplication } from './main.ts';
import { loadConfig, requirePloegExecution } from './config.ts';
import { applicationVersion } from './http.ts';

/** What the check cannot see: `awaited` variables whose Secret the upgrade itself creates, and `unmounted` directories only the workbench has. */
export interface StartCheckLimits { awaited: string[]; unmounted: string[] }

/** What the check found: `started`, `refused` with the reason the server gave, or `undecided` when a limit of the check may be that reason. */
export type StartVerdict =
  | { outcome: 'started'; version: string; bootMs: number }
  | { outcome: 'refused'; version: string; reason: string }
  | { outcome: 'undecided'; version: string; reason: string; limits: StartCheckLimits };

const staysInside: typeof fetch = async () => { throw new Error('The start check calls nothing outside its own process'); };

async function startOnce(): Promise<void> {
  const ownFetch = globalThis.fetch;
  const config = loadConfig([]);
  requirePloegExecution(config);
  globalThis.fetch = staysInside;
  try {
    const app = await createApplication(config);
    try {
      await new Promise<void>((resolve, reject) => { app.server.once('error', reject); app.server.listen(0, '127.0.0.1', resolve); });
      const ready = await ownFetch(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}/readyz`);
      if (!ready.ok) throw new Error(`The server started and answered ${ready.status} on /readyz`);
      await ready.arrayBuffer();
    } finally { await app.close(); }
  } finally { globalThis.fetch = ownFetch; }
}

/**
 * Starts this version with the settings in the environment, on an empty data directory and without a call outside the
 * process, and stops it again. A failure that one of `limits` may explain decides nothing.
 */
export async function checkStart(limits: StartCheckLimits): Promise<StartVerdict> {
  const began = performance.now();
  const version = applicationVersion;
  try {
    await startOnce();
    return { outcome: 'started', version, bootMs: Math.round(performance.now() - began) };
  } catch (error) {
    const reason = String((error as Error)?.message ?? error);
    const awaited = limits.awaited.filter(name => !process.env[name]);
    const unmounted = limits.unmounted.filter(directory => reason.includes(`${directory}/`));
    return awaited.length || unmounted.length ? { outcome: 'undecided', version, reason, limits: { awaited, unmounted } } : { outcome: 'refused', version, reason };
  }
}

const sentence = (text: string) => /[.!?]$/.test(text) ? text : `${text}.`;

/** The one log line a person reads in `kubectl logs`. */
export function startLogLine(verdict: StartVerdict): Record<string, unknown> {
  const { outcome, version } = verdict;
  const event = `start_check.${outcome}`;
  if (outcome === 'started') return { level: 'info', event, version, bootMs: verdict.bootMs, message: `Unfold ${version} starts with these settings. The upgrade goes on.` };
  if (outcome === 'refused') return { level: 'error', event, version, message: `Unfold ${version} does not start with these settings: ${sentence(verdict.reason)} The upgrade stops here and the running version keeps working.` };
  const { awaited, unmounted } = verdict.limits;
  const why = [...awaited.map(name => `the Secret for ${name} is made by this upgrade`), ...unmounted.map(directory => `only the workbench mounts ${directory}`)].join(', and ');
  return { level: 'warn', event, version, ...verdict.limits, message: `Unfold ${version} did not start here: ${sentence(verdict.reason)} That may be because ${why}. The upgrade goes on.` };
}
