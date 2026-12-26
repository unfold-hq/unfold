import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/store.ts';
import { checkDocument, checkRegistry, FeatureFlags, flagSettings, loadRegistry, type FlagOverride, type FlagRegistry, type FlagStore } from '../src/flags.ts';

const meta = (extra: Record<string, unknown> = {}) => ({ kind: 'release', owner: 'Test', created: '2026-10-13', expires: '2027-01-13', title: 'A flag', description: 'For tests.', client: true, labs: true, ...extra });

function registry(): FlagRegistry {
  return checkRegistry({
    $evaluators: { 'labs-choice': { if: [{ in: [{ var: '$flagd.flagKey' }, { var: 'labsOff' }] }, 'off', { in: [{ var: '$flagd.flagKey' }, { var: 'labs' }] }, 'on', null] } },
    flags: {
      'work.labs': { state: 'ENABLED', variants: { on: true, off: false }, defaultVariant: 'off', targeting: { $ref: 'labs-choice' }, metadata: meta() },
      'work.static': { state: 'ENABLED', variants: { on: true, off: false }, defaultVariant: 'on', metadata: meta({ kind: 'ops', expires: undefined, client: false, labs: false }) },
      'work.team': { state: 'ENABLED', variants: { on: true, off: false }, defaultVariant: 'off', targeting: { if: [{ in: [{ var: 'team' }, ['bronze']] }, 'on', null] }, metadata: meta({ kind: 'permission', expires: undefined, client: false, labs: false }) },
      'work.broken': { state: 'ENABLED', variants: { on: true, off: false }, defaultVariant: 'off', targeting: { nonsense: [1] }, metadata: meta({ labs: false }) },
    },
  });
}

const quiet = () => {};

function memoryStore(): FlagStore & { saved: Record<string, FlagOverride> } {
  const saved: Record<string, FlagOverride> = {};
  return {
    saved,
    flagOverrides: () => ({ ...saved }),
    setFlagOverride: (key, override) => { if (override) saved[key] = override; else delete saved[key]; },
  };
}

test('a flag without targeting resolves its default variant as STATIC, and an unknown flag falls back with FLAG_NOT_FOUND', () => {
  const flags = new FeatureFlags({ registry: registry(), log: quiet });
  assert.deepEqual(flags.evaluate('work.static', false, {}), { flagKey: 'work.static', value: true, variant: 'on', reason: 'STATIC', flagMetadata: { source: 'code', kind: 'ops' } });
  const missing = flags.evaluate('work.nothing', true, {});
  assert.equal(missing.value, true);
  assert.equal(missing.errorCode, 'FLAG_NOT_FOUND');
});

test('the shared labs evaluator turns a flag on for a person who opted in, off for one who opted out, and leaves the default otherwise', () => {
  const flags = new FeatureFlags({ registry: registry(), log: quiet });
  assert.equal((flags.evaluate('work.labs', false, { targetingKey: 'a' })).reason, 'DEFAULT');
  assert.equal(flags.enabled('work.labs', { targetingKey: 'b', labs: ['work.labs'] }), true);
  const rolledOut = new FeatureFlags({ registry: registry(), settings: { document: { flags: { 'work.labs': { defaultVariant: 'on' } } }, unknown: [] }, log: quiet });
  assert.equal(rolledOut.enabled('work.labs', { targetingKey: 'c' }), true, 'a deployment rolls it out to everyone');
  assert.equal(rolledOut.enabled('work.labs', { targetingKey: 'c', labsOff: ['work.labs'] }), false, 'and a person can still opt out');
});

test('a disabled flag returns the caller default with reason DISABLED', () => {
  const flags = new FeatureFlags({ registry: registry(), settings: { document: { flags: { 'work.static': { state: 'DISABLED' } } }, unknown: [] }, log: quiet });
  const disabled = flags.evaluate('work.static', false, {});
  assert.deepEqual([disabled.value, disabled.reason], [false, 'DISABLED']);
});

test('an administrator override beats every rule, persists through its store and is counted per variant', () => {
  const store = memoryStore();
  const flags = new FeatureFlags({ registry: registry(), store, now: () => new Date('2026-10-13T12:00:00Z'), log: quiet });
  flags.setOverride('work.labs', 'on', 'Ryan', 'Demo for the team');
  assert.deepEqual(store.saved['work.labs'], { variant: 'on', reason: 'Demo for the team', by: 'Ryan', at: '2026-10-13T12:00:00.000Z' });
  const forced = flags.evaluate('work.labs', false, { labsOff: ['work.labs'] });
  assert.deepEqual([forced.value, forced.flagMetadata.source], [true, 'override']);
  assert.throws(() => flags.setOverride('work.labs', 'maybe', 'Ryan', 'x'), /Choose one of on, off/);
  flags.setOverride('work.labs', null, 'Ryan', '');
  assert.equal(flags.enabled('work.labs', {}), false);
  assert.deepEqual(flags.evaluations('work.labs'), { on: 1, off: 1 });
});

test('the browser gets only client flags, as values; Labs lists only Labs flags', () => {
  const flags = new FeatureFlags({ registry: registry(), log: quiet });
  assert.deepEqual(flags.clientValues({ targetingKey: 'x', labs: ['work.labs'] }), { 'work.labs': true, 'work.broken': false });
  assert.deepEqual(flags.labs({}).map(entry => entry.key), ['work.labs']);
});

test('a deployment document may change a known flag but not its metadata, and an unknown flag is reported and ignored', () => {
  const { document, unknown } = checkDocument({ flags: { 'work.labs': { defaultVariant: 'on' }, 'work.future': { state: 'ENABLED' } } }, registry());
  assert.deepEqual(unknown, ['work.future']);
  assert.deepEqual(document.flags, { 'work.labs': { defaultVariant: 'on' } });
  assert.throws(() => checkDocument({ flags: { 'work.labs': { metadata: {} } } }, registry()), /belongs to the code's registry/);
  assert.throws(() => checkDocument({ flags: { 'work.labs': { defaultVariant: 'maybe' } } }, registry()), /names no variant/);
  assert.equal(flagSettings({ file: 'flags.json' }, registry(), {}).file?.endsWith('flags.json'), true);
  assert.equal(flagSettings({}, registry(), { UNFOLD_FLAGS_FILE: '/etc/unfold-flags/flags.json' }).file, '/etc/unfold-flags/flags.json');
});

test('the registry rejects a release flag without a removal date and a key that is not area.feature-name', () => {
  assert.throws(() => checkRegistry({ flags: { 'work.x': { state: 'ENABLED', variants: { on: true }, defaultVariant: 'on', metadata: meta({ expires: undefined }) } } }), /expires is required for a release flag/);
  assert.throws(() => checkRegistry({ flags: { Work: { state: 'ENABLED', variants: { on: true }, defaultVariant: 'on', metadata: meta() } } }), /area.feature-name/);
  const shipped = loadRegistry();
  assert.equal(shipped.flags['work.clear-page'].defaultVariant, 'off', 'the clear page ships off');
  assert.throws(() => checkRegistry({ flags: { 'work.x': { state: 'ENABLED', variants: { ink: 'ink' }, defaultVariant: 'ink', metadata: meta() } } }), /must be true or false/);
  assert.throws(() => checkRegistry({ flags: { 'work.x': { state: 'ENABLED', variants: { on: true }, defaultVariant: 'on', metadata: meta({ kind: 'experiment' }) } } }), /kind must be one of release, ops, permission/);
});

test('the watched flag file applies valid changes and keeps the last good rules when a change is invalid', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'unfold-flags-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'flags.json');
  await writeFile(file, JSON.stringify({ flags: { 'work.labs': { defaultVariant: 'on' } } }));
  const lines: string[] = [];
  const flags = new FeatureFlags({ registry: registry(), settings: { document: {}, file, unknown: [] }, log: line => lines.push(line) });
  assert.equal(flags.enabled('work.labs', {}), true);
  await writeFile(file, '{ not json');
  assert.equal(flags.reloadFile(), false);
  assert.equal(flags.enabled('work.labs', {}), true, 'the previous rules stay');
  assert.match(flags.fileStatus().error, /JSON/);
  assert.ok(lines.some(line => line.includes('flag.file_invalid')));
});

test('a flag past its removal date reads as expired, and one that served a single variant fifty times reads as settled', () => {
  const flags = new FeatureFlags({ registry: registry(), now: () => new Date('2027-02-01T00:00:00Z'), log: quiet });
  assert.equal(flags.expired('work.labs'), true);
  assert.equal(flags.expired('work.static'), false, 'an ops flag has no removal date');
  for (let i = 0; i < 50; i++) flags.enabled('work.static', {});
  assert.equal(flags.list({}).find(view => view.key === 'work.static')?.settled, 'on');
});

test('an override for named Teams reaches only those Teams and their members, and a member can still opt out', () => {
  const store = memoryStore();
  const flags = new FeatureFlags({ registry: registry(), store, now: () => new Date('2026-12-26T12:00:00Z'), log: quiet });
  flags.setOverride('work.labs', 'on', 'Ryan', 'Bronze first', ['bronze', 'bronze']);
  assert.deepEqual(store.saved['work.labs'].teams, ['bronze']);
  assert.equal(flags.enabled('work.labs', { teams: ['silver', 'bronze'] }), true);
  assert.equal(flags.enabled('work.labs', { teams: ['silver'] }), false);
  assert.equal(flags.enabled('work.labs', {}), false);
  assert.equal(flags.enabled('work.labs', { team: 'silver', teams: ['bronze'] }), false, 'a question about one Team is about that Team only');
  assert.equal(flags.enabled('work.labs', { team: 'bronze' }), true);
  assert.equal(flags.enabled('work.labs', { teams: ['bronze'], labsOff: ['work.labs'] }), false);
  assert.throws(() => flags.setOverride('work.labs', 'on', 'Ryan', 'x', []), { code: 'flag_teams' });
  assert.throws(() => flags.setOverride('work.labs', 'on', 'Ryan', 'x', ['not a team']), { code: 'flag_teams' });
  assert.throws(() => flags.setOverride('work.labs', 'on', 'Ryan', 'x', Array.from({ length: 51 }, (_, index) => `team-${index}`)), { code: 'flag_teams' });
});

test('a rule can turn a flag on per Team, and a rule Unfold cannot read answers the default and is logged once', () => {
  const lines: string[] = [];
  const flags = new FeatureFlags({ registry: registry(), log: line => lines.push(line) });
  assert.equal(flags.enabled('work.team', { team: 'bronze' }), true);
  assert.equal(flags.enabled('work.team', { team: 'silver' }), false);
  const broken = flags.evaluate('work.broken', true, {});
  flags.evaluate('work.broken', true, {});
  assert.deepEqual([broken.value, broken.reason, broken.errorCode], [true, 'ERROR', 'PARSE_ERROR']);
  assert.equal(lines.filter(line => line.includes('flag.evaluation_failed')).length, 1);
  const split = new FeatureFlags({ registry: registry(), settings: { document: { flags: { 'work.team': { targeting: { fractional: [['on', 50], ['off', 50]] } } } }, unknown: [] }, log: quiet });
  assert.equal(split.evaluate('work.team', false, { team: 'bronze' }).errorCode, 'PARSE_ERROR', 'a percentage is not a rule');
});

test('a rollout an earlier version stored changes nothing and is named in the log', () => {
  const lines: string[] = [];
  const flags = new FeatureFlags({ registry: registry(), store: { ...memoryStore(), storedFlagRollouts: () => ['work.gone', 'work.labs'] }, log: line => lines.push(line) });
  assert.equal(flags.enabled('work.labs', {}), false);
  assert.deepEqual(lines.map(line => JSON.parse(line)).map(({ event, flags: named }) => [event, named]), [['flag.rollout_ignored', ['work.labs']]]);
});

test('a database from before Team overrides keeps its overrides, gains the Teams column and names its stored rollouts', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'unfold-flag-store-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'unfold.db');
  const old = new DatabaseSync(file);
  old.exec("CREATE TABLE flag_overrides (flag_key TEXT PRIMARY KEY, variant TEXT NOT NULL, reason TEXT NOT NULL, set_by TEXT NOT NULL, set_at TEXT NOT NULL); INSERT INTO flag_overrides VALUES ('work.clear-page','on','Trial','ada','2026-12-01T00:00:00.000Z'); CREATE TABLE flag_rollouts (flag_key TEXT PRIMARY KEY, spec TEXT NOT NULL, set_by TEXT NOT NULL, set_at TEXT NOT NULL); INSERT INTO flag_rollouts VALUES ('now.clear-page','{}','ada','2026-12-01T00:00:00.000Z');");
  old.close();
  const store = new Store(file);
  t.after(() => store.close());
  assert.deepEqual(store.flagOverrides(), { 'work.clear-page': { variant: 'on', reason: 'Trial', by: 'ada', at: '2026-12-01T00:00:00.000Z' } });
  assert.deepEqual(store.storedFlagRollouts(), ['now.clear-page']);
  const override = { variant: 'on', teams: ['bronze'], reason: 'Bronze', by: 'ada', at: '2026-12-26T00:00:00.000Z' };
  store.setFlagOverride('work.clear-page', override, 'ada');
  assert.deepEqual(store.flagOverrides()['work.clear-page'], override);
});
