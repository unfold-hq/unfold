import type { KnownModel } from './types.ts';

const gatewayName = /^[A-Za-z0-9][A-Za-z0-9_.:/@-]{0,255}$/;
const fields = ['names', 'label', 'runsOn', 'ownHardware'];

function words(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 64 || /[\u0000-\u001f\u007f]/.test(value)) throw new Error(`ploeg.models needs a ${field} of at most 64 characters for each model`);
  return value.trim();
}

function knownModel(value: unknown): KnownModel {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('ploeg.models must list models');
  const data = value as Record<string, unknown>;
  const unknown = Object.keys(data).find(key => !fields.includes(key));
  if (unknown) throw new Error(`ploeg.models has an unknown field ${unknown}`);
  const { names, ownHardware } = data;
  if (!Array.isArray(names) || !names.length || names.length > 20 || names.some(name => typeof name !== 'string' || !gatewayName.test(name))) throw new Error('ploeg.models needs 1 to 20 gateway names for each model');
  if (typeof ownHardware !== 'boolean') throw new Error('ploeg.models needs ownHardware, true or false, for each model');
  return { names: [...new Set(names as string[])], label: words(data.label, 'label'), runsOn: words(data.runsOn, 'runsOn'), ownHardware };
}

/** Reads `ploeg.models`: what people call each gateway model and where it runs. A gateway name belongs to one model. */
export function knownModels(value: unknown): KnownModel[] {
  if (!Array.isArray(value) || value.length > 100) throw new Error('ploeg.models must list at most 100 models');
  const models = value.map(knownModel);
  const names = models.flatMap(model => model.names);
  const twice = names.find((name, index) => names.indexOf(name) !== index);
  if (twice) throw new Error(`ploeg.models names ${twice} twice`);
  return models;
}
