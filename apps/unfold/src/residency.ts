import type { ModelsUsed } from './models-used.ts';
import { configuredPloegs } from './ploeg-settings.ts';
import type { AppConfig } from './types.ts';

export type ResidencyState = 'idle' | 'named' | 'unknown' | 'not_used';
/** Where one part of the system runs, as far as its configuration says; `region` is null whenever nothing Unfold reads names one. */
export type ResidencyPlace = { id: 'unfold' | 'ploeg' | 'workspaces' | 'backups'; title: string; where: string; region: string | null; detail?: string };
/** The "Where your data goes" line on the Status page (Unfold docs, Status design record). */
export type Residency = {
  state: ResidencyState;
  summary: string;
  places: ResidencyPlace[];
  /** Which models answered the Runs Ploeg started, when Ploeg said so. */
  models?: ModelsUsed;
};
export type ResidencyInput = { config: AppConfig; admin: boolean; models?: ModelsUsed | null };

function host(url: string): string {
  try { return new URL(url).host; } catch { return url; }
}

const backupRegion = (region: string): string | null => ['auto', 'us-east-1'].includes(region) ? null : region;

/** Where Unfold, Ploeg and the agent workspaces run. Unfold reads no region for any of them, so each says so instead of guessing. */
export function residencyPlaces(config: AppConfig, admin: boolean): ResidencyPlace[] {
  const unknown = 'Unfold’s configuration names no region and Unfold reads no node labels, so the region is unknown.';
  const places: ResidencyPlace[] = [{ id: 'unfold', title: 'Unfold', where: config.mode === 'demo' ? 'This machine, as a demo' : 'The machine or cluster that runs this workbench', region: null, detail: unknown }];
  if (!config.ploeg) places.push({ id: 'ploeg', title: 'Ploeg', where: 'Not connected', region: null });
  else if (config.ploeg.demo) places.push({ id: 'ploeg', title: 'Ploeg', where: 'Illustrative demo data inside Unfold', region: null });
  for (const ploeg of configuredPloegs(config)) places.push({ id: 'ploeg', title: ploeg.name, where: admin ? `The Ploeg API at ${host(ploeg.url)}` : 'The connected Ploeg API', region: null, detail: unknown });
  if (config.ploeg && !config.ploeg.demo) places.push({ id: 'workspaces', title: 'Agent workspaces', where: 'Where Ploeg starts each Run', region: null, detail: unknown });
  if (config.backup) places.push({ id: 'backups', title: 'Backups of Unfold', where: admin ? `The bucket at ${host(config.backup.bucket.url)}` : 'A bucket', region: backupRegion(config.backup.bucket.region), detail: `Encrypted with Unfold’s own key before they leave, and kept for ${config.backup.keepDays} days.` });
  return places;
}

const gatewayDecides = 'The gateway decides which provider and region serve a model, and Unfold cannot read that.';
/** What the Status page says about the models that answered the Runs of the last 7 days. */
function modelsAnswered({ runs, models, truncated }: ModelsUsed): { state: 'named' | 'idle' | 'unknown'; summary: string } {
  if (!runs) return { state: 'idle', summary: 'No agent finished a Run in the last 7 days, so no model was sent anything.' };
  const finished = `${truncated ? 'the newest ' : ''}${runs === 1 ? 'one Run' : `${runs} Runs`} of the last 7 days`;
  if (!models.length) return { state: 'unknown', summary: `Ploeg knows no model for ${finished}. ${gatewayDecides}` };
  return { state: 'named', summary: `${models.length === 1 ? `One model, ${models[0].name},` : `${models.length} models`} answered ${finished}. ${gatewayDecides}` };
}

/** Only an administrator can give a model a price, so nobody else reads which ones cost nothing. */
function withoutPrices(used: ModelsUsed): ModelsUsed {
  return { ...used, models: used.models.map(({ free, ...model }) => model) };
}

/** Which models answered the Runs of the last 7 days, and where each part of the system runs. */
export function residencyReport({ config, admin, models }: ResidencyInput): Residency {
  const places = residencyPlaces(config, admin);
  if (config.mode === 'demo') return { places, state: 'not_used', summary: 'This is a demo. It makes no model calls, so no request leaves this machine and none is shown.' };
  if (models) return { places, models: admin ? models : withoutPrices(models), ...modelsAnswered(models) };
  return { places, state: 'unknown', summary: 'Ploeg budgets every Run, and the gateway’s own policy decides where requests go. Which providers and regions answered is unknown to Unfold.' };
}
