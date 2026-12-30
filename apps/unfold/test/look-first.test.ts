import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { User } from '../src/types.ts';
import type { PloegDetail } from '../src/ploeg.ts';
import type { WorkItemFacts } from '../src/cards/facts.ts';
import { lookFirst, type ChangeBeside, type ChangedFile, type LaterMerge, type RunRemark } from '../src/review/look-first.ts';
import { pathRules } from '../src/review/path-rules.ts';
import type { WaitingChange } from '../src/review/same-files.ts';
import { LookFirstService, runRemarks, type AlertedCourse, type LookFirstSource } from '../src/review/service.ts';
import { findDeliveryPublisher } from '../src/delivery-publisher.ts';
import { laterChanges, laterChangesNote } from '../public/core/look-first.js';
import { application, request } from './api-support.ts';
import { lookFirstPart } from '../public/screens/work/look.js';

const modified = (...paths: string[]): ChangedFile[] => paths.map(path => ({ path, status: 'modified' }));
const remark = (problem: string, extra: Partial<RunRemark> = {}): RunRemark => ({ runId: '7', role: 'implementer', round: 1, problem, at: '2026-12-20T09:00:00Z', ...extra });
const look = (files: ChangedFile[] | null, { task = 'Make the date readable', lines = 20, ci = 'success', remarks = [] as RunRemark[], rules = pathRules(undefined), later = [] as LaterMerge[], beside = [] as ChangeBeside[] } = {}) => lookFirst({ task, files, lines, ci, remarks, rules, later, beside });
const kinds = (points: { kind: string }[]) => points.map(point => point.kind);
const tested = 'test/date.test.ts';

test('the path rules of a repository are compiled once', () => {
  const settings = { shape: { testPaths: ['checks/**'] } };
  assert.equal(pathRules(settings), pathRules(settings));
  assert.equal(pathRules(undefined), pathRules(undefined));
  assert.deepEqual([pathRules(settings).test('checks/a.ts'), pathRules(undefined).test('checks/a.ts')], [true, false]);
});

test('a small change inside its task gives nothing to look at first', () => {
  assert.deepEqual(look(modified('src/date.ts', tested)), []);
  assert.deepEqual(look(modified('docs/guide.md')), [], 'documentation needs no test');
});

test('a removed test file comes before a place the task does not mention, and that before one it does', () => {
  const files = [...modified('.github/workflows/ci.yml', 'db/migrations/0042_dates.sql', 'src/date.ts'), { path: 'test/old-date.test.ts', status: 'deleted' }];
  const points = look(files, { task: 'Store the date in its own column' });
  assert.deepEqual(points.map(point => [point.kind, point.asked]), [['tests_removed', null], ['pipeline', false], ['database', true]]);
  assert.equal(points[0].title, 'Removes 1 test file');
  assert.deepEqual(points[2].paths, ['db/migrations/0042_dates.sql']);
});

test('money, access, data and secrets are worth a look even when the task asks for them, the rest only when it does not', () => {
  const asked = (task: string, path: string) => kinds(look(modified(path, tested), { task }));
  assert.deepEqual(asked('De korting op de factuur klopt niet', 'app/Services/InvoiceTotal.php'), ['money']);
  assert.deepEqual(asked('Users with a role may export', 'app/Policies/ExportPolicy.php'), ['access']);
  assert.deepEqual(asked('Update the lodash package', 'package.json'), []);
  assert.deepEqual(asked('Make the date readable', 'package.json'), ['dependencies']);
  assert.deepEqual(asked('Deploy on two nodes', 'ops/helm/app/values.yaml'), []);
  assert.deepEqual(asked('Explain the rounding rule to agents', 'AGENTS.md'), []);
  assert.deepEqual(asked('Make the date readable', 'AGENTS.md'), ['agents']);
});

test('a path is judged by its words, not by letters that happen to be inside them', () => {
  for (const path of ['src/author.ts', 'src/checkout.js', 'src/taxonomy.ts', '.env.example', 'scripts/network-policies.sh', 'src/pricelessness.ts', 'src/keyboard.ts']) assert.deepEqual(kinds(look(modified(path, tested))), [], path);
  for (const [path, kind] of [['src/UserAuth.ts', 'access'], ['.env.production', 'secrets'], ['certs/server.pem', 'secrets'], ['src/refund-price.ts', 'money'], ['Dockerfile', 'deployment'], ['.gitlab-ci.yml', 'pipeline']]) assert.deepEqual(kinds(look(modified(path, tested))), [kind], path);
  assert.deepEqual(kinds(look(modified('test/auth.test.ts', 'docs/payments.md'))), [], 'a test or a document about money or access is not the thing itself');
});

test('a file the task names by its name is asked for', () => {
  assert.deepEqual(look(modified('ops/docker/Dockerfile', tested), { task: 'Pin the base image in the Dockerfile' }), []);
  assert.equal(look(modified('src/login.ts', tested), { task: 'Fix the typo in login.ts' })[0].asked, true);
});

test('a repository adds its own sensitive paths and says what its tests are', () => {
  const rules = pathRules({ rarity: { attentionPaths: ['src/engine/**'] }, shape: { testPaths: ['checks/**'] } });
  assert.deepEqual(kinds(look(modified('src/engine/core.ts', 'checks/core.ts'), { rules })), ['marked']);
  assert.deepEqual(kinds(look(modified('src/engine/core.ts', tested))), [], 'without the rule it is an ordinary file');
});

test('a push without a test run counts only while CI said nothing', () => {
  const remarks = [remark('order')];
  assert.deepEqual(kinds(look(modified('src/date.ts', tested), { remarks, ci: '' })), ['untested']);
  for (const ci of ['success', 'failure', 'pending']) assert.deepEqual(look(modified('src/date.ts', tested), { remarks, ci }), [], ci);
});

test('a push while the tests failed goes before one without a test, and also counts only while CI said nothing', () => {
  const remarks = [remark('failing_ship', { runId: '8' }), remark('order')];
  const points = look(modified('src/date.ts', tested), { remarks, ci: '' });
  assert.deepEqual(points.map(point => [point.kind, point.runId]), [['tests_failed', '8']]);
  assert.deepEqual(look(modified('src/date.ts', tested), { remarks, ci: 'failure' }), [], 'CI says it already');
});

test('a failing test that the agent changed until it passed is worth a look, whatever CI says', () => {
  const [point, ...rest] = look(modified('src/date.ts', tested), { remarks: [remark('bent_test', { reason: 'Its tests failed, it changed only date.test.ts, and then they passed' })], ci: 'success' });
  assert.deepEqual([point.kind, point.runId, point.paths, rest], ['bent_test', '7', [tested], []]);
  assert.equal(point.detail, 'Its tests failed, it changed only date.test.ts, and then they passed. Check that it still asks for the right thing.');
});

test('what an agent did on the way says which Run and when, once per kind, and a crossed tripwire comes first', () => {
  const points = look([{ path: tested, status: 'deleted' }], { remarks: [remark('off_brief'), remark('off_brief', { runId: '8' }), remark('repeat'), remark('tripwire', { runId: '9', role: 'reviewer', round: 2 })] });
  assert.deepEqual(points.map(point => [point.kind, point.runId]), [['tripwire', '9'], ['tests_removed', null], ['off_brief', '7']]);
  assert.deepEqual([points[0].role, points[0].round, points[0].at], ['reviewer', 2, '2026-12-20T09:00:00Z']);
});

test('a big change and a change without a test close the list', () => {
  assert.deepEqual(look(modified('src/date.ts'), { lines: 1240 }).map(point => point.title), ['A big change: 1240 lines in 1 file', 'No test changed with it']);
  assert.deepEqual(kinds(look(modified('src/date.ts', tested), { lines: null as unknown as number })), []);
});

const merge = (workItemId: string, title: string, ...paths: string[]): LaterMerge => ({ workItemId, title, number: Number(workItemId), files: modified(...paths) });

test('a change that went in after the agents finished counts when it touches the same code', () => {
  const later = [merge('8', 'New prices', 'src/prices.ts', 'test/prices.test.ts'), merge('9', 'Opening hours', 'src/opening.ts', tested, 'docs/guide.md'), merge('10', 'Discount code', 'src/discounts.ts')];
  const [point, money] = look(modified('src/invoice.ts', tested, 'docs/guide.md'), { later });
  assert.deepEqual([point.kind, money.kind], ['later_merges', 'money']);
  assert.equal(point.title, '2 other changes went in after the agents finished this one');
  assert.equal(point.detail, 'They also change code about money. The agents did not see them: check that they all fit together, or send this back and name them.');
  assert.deepEqual(point.changes, [{ workItemId: '8', title: 'New prices', number: 8 }, { workItemId: '10', title: 'Discount code', number: 10 }]);
  const [same] = look(modified('src/date.ts', tested), { later: [merge('11', 'Shorter dates', 'src/date.ts', tested)] });
  assert.equal(same.detail, 'It also changes the same file. The agents did not see it: check that both fit together, or send this back and name it.');
  assert.deepEqual([same.paths, same.files], [['src/date.ts'], 1]);
  assert.deepEqual(look(modified('src/date.ts', tested, 'docs/guide.md'), { later }), [], 'a shared test or document, or a change elsewhere, says nothing');
});

test('a pull request that changes nothing says so instead of "nothing stands out"', () => {
  const points = look([], { lines: 0 });
  assert.deepEqual(kinds(points), ['empty']);
  const html = lookFirstPart({ data: { points: points.map(entry => ({ ...entry, paths: [] })), files: 0, truncated: false }, error: null }, { id: '42' });
  assert.match(html, /data-tone="danger".*The pull request changes no file/s);
  assert.doesNotMatch(html, /Nothing stands out/);
});

test('files nobody knows are never guessed', () => {
  assert.deepEqual(look(null), []);
  assert.deepEqual(kinds(look(null, { remarks: [remark('off_brief')] })), ['off_brief']);
});

const ann: User = { id: 'ann', name: 'Ann', role: 'viewer' };
const pullRequest = (extra: object = {}) => ({ forge: 'github', url: 'https://github.com/example/shop/pull/5', state: 'open', openedAt: '2026-12-20T08:00:00Z', firstSeenAt: '2026-12-20T08:00:00Z', number: 5, owner: 'Example', repo: 'shop', headSha: 'abc', additions: 10, deletions: 2, commitStatus: null, changedPaths: { headSha: 'abc', truncated: false, capturedAt: '2026-12-20T09:00:00Z', paths: [{ path: 'src/engine/core.ts', status: 'modified' }, { path: tested, status: 'modified' }] }, ...extra });

function service(pullRequests: object[], course: () => Promise<AlertedCourse> = async () => ({ runs: [] }) as unknown as AlertedCourse, runs: object[] = [{ id: '7', role: 'implementer', round: 1 }], others: () => Promise<object[]> = async () => []) {
  const asked: string[][] = [];
  const lines: string[] = [];
  const detail = { item: { id: '42', team: 'bronze', title: 'Make the date readable', description: '' }, runs, demo: false } as unknown as PloegDetail;
  const reader = new LookFirstService({ detail: async () => detail, workItemFacts: async () => ({ pullRequests }) as unknown as WorkItemFacts, factsSince: async (...query) => { asked.push(query); return await others() as WorkItemFacts[]; }, course }, { demo: false, repositories: { 'example/shop': { rarity: { sensitivePaths: ['src/engine/**'] } } }, log: line => lines.push(line) });
  return { reader, lines, asked };
}

test('the open pull request is read with the rules of its repository', async () => {
  const { reader } = service([pullRequest({ state: 'merged', number: 4 }), pullRequest()]);
  const { points, files, headSha, truncated } = await reader.read(ann, '42');
  assert.deepEqual([kinds(points), files, headSha, truncated], [['marked'], 2, 'abc', false]);
  assert.match(points[0].paths[0].url ?? '', /^https:\/\/github\.com\/example\/shop\/pull\/5\/files#diff-[0-9a-f]{64}$/);
});

test('a place a person asked for later counts as asked for', async () => {
  const facts = async () => ({ pullRequests: [pullRequest({ changedPaths: { headSha: 'abc', capturedAt: '2026-12-20T09:00:00Z', truncated: false, paths: [...modified('db/migrations/0042_dates.sql', tested)] } })] }) as unknown as WorkItemFacts;
  const detail = async () => ({ item: { id: '42', team: 'bronze', title: 'Make the date readable', description: '' }, runs: [{ id: '7', role: 'implementer', round: 1 }], demo: false }) as unknown as PloegDetail;
  const read = async (text: string) => (await new LookFirstService({ detail, workItemFacts: facts, factsSince: async () => [], course: async () => ({ runs: [] }) as unknown as AlertedCourse, personNotes: async () => [{ at: '2026-12-20T09:11:00.000Z', by: 'ann', text }] }, { demo: false }).read(ann, '42')).points.map(point => [point.kind, point.asked]);
  assert.deepEqual(await read('Make it shorter'), [['database', false]]);
  assert.deepEqual(await read('Give the date its own column in the database'), [['database', true]]);
});

test('every file a point names leads to its place in the changes, as each forge builds that address', () => {
  const path = 'apps/unfold/changes/health-fits-real-runs.md';
  const diffLink = ({ forge, url }: { forge: string; url: string }, file: string) => findDeliveryPublisher(forge)!.changedFileUrl(url, file);
  assert.equal(diffLink({ forge: 'github', url: 'https://github.com/example/shop/pull/5' }, path), 'https://github.com/example/shop/pull/5/files#diff-6576650c546191e9922fd686c9cd4949f5682c2595b10f4ca85f487616b05b10');
  assert.equal(diffLink({ forge: 'gitlab', url: 'https://git.example/a/shop/-/merge_requests/5' }, 'README.md'), 'https://git.example/a/shop/-/merge_requests/5/diffs#8ec9a00bfd09b3190ac6b22251dbb1aa95a0579d');
  assert.equal(diffLink({ forge: 'forgejo', url: 'https://git.example/a/shop/pulls/5' }, 'README.md'), 'https://git.example/a/shop/pulls/5/files#diff-8ec9a00bfd09b3190ac6b22251dbb1aa95a0579d');
  for (const [forge, url] of [['github', ''], ['github', 'javascript:alert(1)//5'], ['github', 'https://github.com/example/shop/pull/5?x=1']]) assert.equal(diffLink({ forge, url }, path), null, url);
});

const wroteAndRead = [{ id: '7', role: 'implementer', round: 1, writes: true, finishedAt: '2026-12-20T09:00:00Z' }, { id: '8', role: 'reviewer', round: 2, writes: false, finishedAt: '2026-12-20T10:00:00Z' }];

test('only what merged into the same branch after the last writer finished is a later change', async () => {
  const merged = (extra: object = {}) => pullRequest({ state: 'merged', number: 6, mergedAt: '2026-12-20T09:30:00Z', ...extra });
  const entry = (id: string, ...pullRequests: object[]) => ({ workItem: { id, title: `Work ${id}` }, pullRequests });
  const others = async () => [
    entry('42', merged()), entry('43', merged()), entry('44', merged({ mergedAt: '2026-12-20T08:59:00Z' })), entry('45', merged({ repo: 'other' })),
    entry('46', merged({ state: 'closed', mergedAt: null })), entry('47', merged({ mergedAt: '2026-12-20T11:00:00Z', number: 7 })), entry('48', merged({ baseBranch: 'release' })),
  ];
  const { reader, asked } = service([pullRequest({ baseBranch: 'main' })], undefined, wroteAndRead, others);
  const { points } = await reader.read(ann, '42');
  assert.deepEqual(asked, [['bronze', '2026-12-20T09:00:00Z']]);
  assert.deepEqual(points[0].changes, [{ workItemId: '47', title: 'Work 47', number: 7 }, { workItemId: '43', title: 'Work 43', number: 6 }], 'the newest first');
});

test('changes that wait next to this one in the same file are named after what already went in, with the words of their writer', () => {
  const change = (workItemId: string) => ({ workItemId, title: `Update express ${workItemId}`, number: Number(workItemId), says: 'express goes to 4.20.0.' });
  const later = [{ workItemId: '9', title: 'Update marked', number: 9, files: modified('package.json') }];
  const points = look(modified('package.json', 'package-lock.json'), { task: 'Update a package', later, beside: [{ change: change('7'), same: ['package.json', 'package-lock.json'] }, { change: change('8'), same: ['package.json'] }] });
  assert.deepEqual(kinds(points).slice(0, 2), ['later_merges', 'same_files']);
  assert.deepEqual([points[1].title, points[1].detail, points[1].paths, points[1].changes], ['2 other changes wait for review in the same files', 'Merge one, and the others may conflict with it or no longer be needed. Decide which goes in first.', ['package.json', 'package-lock.json'], [change('7'), change('8')]]);
  const [one] = look(modified('src/date.ts', tested), { beside: [{ change: change('7'), same: ['src/date.ts'] }] });
  assert.deepEqual([one.title, one.detail], ['1 other change waits for review in the same file', 'Merge one, and the other may conflict with it or no longer be needed. Decide which goes in first.']);
  const html = lookFirstPart({ data: { points: [{ ...one, paths: [], changes: [{ ...one.changes[0], says: '<b>4.20.0</b>' }] }], files: 1, truncated: false }, error: null }, { id: '42', canSendBack: true });
  assert.match(html, /data-tone="attention"[^]*href="#work\/7"[^]*“&lt;b&gt;4\.20\.0&lt;\/b&gt;”[^]*pull request #7/);
  assert.doesNotMatch(html, /work-send-back-later/, 'the agents have nothing to repair before one of them goes in');
});

test('the changes next to this one are read for the person who looks, and cost only their point when that fails', async () => {
  const detail = async () => ({ item: { id: '42', team: 'bronze', title: 'Update a package', description: '' }, runs: [], demo: false }) as unknown as PloegDetail;
  const open = (number: number, path: string) => pullRequest({ number, changedPaths: { headSha: 'abc', capturedAt: '2026-12-20T09:00:00Z', truncated: false, paths: modified(path) } });
  const lines: string[] = [];
  const read = async (waitingBeside: LookFirstSource['waitingBeside']) => (await new LookFirstService({ detail, workItemFacts: async () => ({ pullRequests: [open(5, 'package.json')] }) as unknown as WorkItemFacts, factsSince: async () => [], course: async () => ({ runs: [] }) as unknown as AlertedCourse, waitingBeside }, { demo: false, log: line => lines.push(line) }).read(ann, '42')).points;
  const waiting = (number: number, path: string) => ({ workItemId: String(number), title: `Work ${number}`, number, pullRequest: open(number, path) }) as unknown as WaitingChange;
  const [point] = await read(async user => { assert.equal(user, ann); return [waiting(5, 'package.json'), waiting(6, 'package.json'), waiting(7, 'src/cart.ts')]; });
  assert.deepEqual([point.kind, point.changes], ['same_files', [{ workItemId: '6', title: 'Work 6', number: 6 }]], 'another file, or the same pull request under another Work Item, is no other change');
  assert.deepEqual(kinds(await read(async () => { throw new Error('Ploeg did not answer'); })).filter(kind => kind === 'same_files'), []);
  assert.equal(JSON.parse(lines[0]).event, 'look_first.same_files_unread');
});

test('later changes that cannot be read cost their point, never the answer', async () => {
  const { reader, lines } = service([pullRequest()], undefined, wroteAndRead, async () => { throw new Error('Ploeg did not answer'); });
  assert.deepEqual(kinds((await reader.read(ann, '42')).points), ['marked']);
  assert.equal(JSON.parse(lines[0]).event, 'look_first.later_merges_unread');
});

test('the part names the later changes, three at most, and escapes their titles', () => {
  const changes = ['<b>Prices</b>', 'Codes', 'Hours', 'Dates'].map((title, index) => ({ workItemId: String(index + 1), title, number: index + 5 }));
  const entry = { data: { points: [{ kind: 'later_merges', title: 'Later', detail: '', asked: null, paths: [], files: 0, changes, runId: null, role: '', round: null, at: null }], files: 2, truncated: false }, error: null };
  const html = lookFirstPart(entry, { id: '42' });
  assert.match(html, /data-tone="attention"/);
  assert.match(html, /href="#work\/1"><span data-private>&lt;b&gt;Prices&lt;\/b&gt;<\/span><\/a>[^]*pull request #5</);
  assert.match(html, /And 1 more change/);
  assert.doesNotMatch(html, /Dates/);
  assert.doesNotMatch(html, /Send back/, 'a reader cannot send work back');
  assert.match(lookFirstPart(entry, { id: '42', canSendBack: true }), /data-action="work-send-back-later"[^>]*data-id="42"[^]*Send back and name them/);
});

test('sending work back for later changes names each of them for the agents', () => {
  const changes = [{ workItemId: '8', title: `New\n  prices ${'x'.repeat(200)}`, number: 7 }, { workItemId: '9', title: 'Codes', number: 8 }];
  assert.match(laterChangesNote(changes), /^These changes went in after you finished: “New prices x{109}” \(pull request #7\), “Codes” \(pull request #8\)\. Bring this pull request up to date/);
  assert.match(laterChangesNote(changes.slice(1)), /^This change went in after you finished: “Codes” \(pull request #8\)\./);
  assert.deepEqual(laterChanges({ data: { points: [{ kind: 'money' }, { kind: 'later_merges', changes }] } }), changes);
  assert.deepEqual(laterChanges(null), []);
});

test('the part shows three points, the rest behind a fold, and escapes what a repository names its files', () => {
  const point = (kind: string, extra: object = {}) => ({ kind, title: `Point ${kind}`, detail: '', asked: null, paths: [], files: 0, runId: null, role: '', round: null, at: null, ...extra });
  const html = lookFirstPart({ data: { points: [point('tests_removed', { files: 5, paths: [{ path: 'test/<b>.ts', url: 'https://git.example/a/shop/pulls/5/files#diff-1' }] }), point('pipeline', { asked: false }), point('money', { asked: true }), point('big')], files: 9, truncated: false }, error: null }, { id: '42' });
  assert.match(html, /<a href="https:\/\/git\.example\/a\/shop\/pulls\/5\/files#diff-1"[^>]*><code>test\/&lt;b&gt;\.ts<\/code>/);
  assert.match(html, /and 4 more files/);
  assert.match(html, /1 more thing to look at/);
  assert.equal(html.match(/The task does not mention it\./g)?.length, 1);
});

test('the part says so when nothing stands out, when the files are not known and when only a part was read', () => {
  const part = (data: object) => lookFirstPart({ data: { points: [], files: 4, truncated: false, ...data }, error: null }, { id: '42' });
  assert.match(part({}), /looked at the 4 changed files and at how the agents worked\. Nothing stands out\./);
  assert.match(lookFirstPart({ data: { points: [], files: 1, truncated: false }, error: null }, { id: '42', byPerson: true }), /looked at the 1 changed file\. Nothing stands out\./, 'no agent worked on a change a person made');
  assert.match(part({ files: null }), /Which files changed is not known yet/);
  assert.match(part({ files: 200, truncated: true }), /read the first 200 changed files of this change, not all of them/);
  assert.equal(lookFirstPart(null, { id: '42' }), '');
  assert.match(lookFirstPart({ data: null, error: { message: 'Ploeg did not answer.' } }, { id: '42' }), /Ploeg did not answer/);
});

test('after a repair the files count as not known until Ploeg has read the pull request again', async () => {
  const run = (id: string, startedAt: string, extra: object = {}) => ({ id, role: 'builder', round: Number(id), writes: true, startedAt, outcome: Number(id) > 1 ? 'pr_updated' : 'pr_opened', ...extra });
  const read = async (...runs: object[]) => { const { reader } = service([pullRequest({ commitStatus: { state: 'success' } })], async () => ({ runs: [{ runId: '2', problems: [], remarks: [{ key: 'failing_ship', peak: 50, open: true, peakAt: null }] }] }) as unknown as AlertedCourse, runs); const { files, points } = await reader.read(ann, '42'); return [files, kinds(points)]; };
  const first = run('1', '2026-12-20T07:00:00Z');
  assert.deepEqual(await read(first, run('2', '2026-12-20T10:00:00Z')), [null, ['tests_failed']], 'and what CI said was about the change before');
  assert.deepEqual(await read(first, run('2', '2026-12-20T08:30:00Z')), [2, ['marked']]);
  assert.deepEqual(await read(first, run('2', '2026-12-20T10:00:00Z', { outcome: 'no_change_needed' })), [2, ['marked']]);
});

test('a list of files from before the last push, or no pull request at all, counts as not known', async () => {
  assert.equal((await service([pullRequest({ headSha: 'def' })]).reader.read(ann, '42')).files, null);
  assert.deepEqual(await service([]).reader.read(ann, '42'), { workItemId: '42', points: [], fits: null, files: null, truncated: false, headSha: '', capturedAt: null, demo: false });
});

test('a course that cannot be read costs its remarks, never the answer', async () => {
  const { reader, lines } = service([pullRequest()], async () => { throw new Error('Ploeg did not answer'); });
  assert.deepEqual(kinds((await reader.read(ann, '42')).points), ['marked']);
  assert.equal(JSON.parse(lines[0]).event, 'look_first.course_unread');
});

test('a problem counts from fifty percent off course, unless a person said it was fine', () => {
  const problem = (key: string, peak: number) => ({ key, peak, peakAt: '2026-12-20T09:00:00Z' });
  const course = { runs: [{ runId: '7', problems: [problem('off_brief', 100), problem('tripwire', 50)], remarks: [problem('order', 25)], alerts: [{ problem: 'off_brief', verdict: 'fine' }] }] } as unknown as AlertedCourse;
  assert.deepEqual(runRemarks({ runs: [{ id: '7', role: 'implementer', round: 1 }] } as unknown as PloegDetail, course), [{ runId: '7', role: 'implementer', round: 1, problem: 'tripwire', at: '2026-12-20T09:00:00Z' }]);
  assert.deepEqual(runRemarks({ runs: [] } as unknown as PloegDetail, null), []);
});

test('how the last push was tested is about the newest Run that wrote, and a fading problem counts from any reading', () => {
  const flown = (runId: string, ...remarks: [key: string, peak: number, open: boolean][]) => ({ runId, problems: [], remarks: remarks.map(([key, peak, open]) => ({ key, peak, open, peakAt: '2026-12-20T09:00:00Z', reason: key })), alerts: [] });
  const runs = [{ id: '7', role: 'builder', round: 1, writes: true, startedAt: '2026-12-20T09:00:00Z' }, { id: '8', role: 'reviewer', round: 1, writes: false, startedAt: '2026-12-20T09:30:00Z' }, { id: '9', role: 'builder', round: 2, writes: true, startedAt: '2026-12-20T10:00:00Z' }];
  const told = (...course: unknown[]) => runRemarks({ runs } as unknown as PloegDetail, { runs: course } as unknown as AlertedCourse).map(found => [found.runId, found.problem]);
  assert.deepEqual(told(flown('7', ['failing_ship', 50, true], ['order', 45, false]), flown('9')), [], 'the repair replaced that push');
  assert.deepEqual(told(flown('9', ['failing_ship', 50, true])), [['9', 'failing_ship']]);
  assert.deepEqual(told(flown('9', ['failing_ship', 50, false])), [], 'the tests passed afterwards');
  assert.deepEqual(told(flown('9', ['order', 45, false])), [['9', 'order']], 'a push fades from its first second');
  assert.deepEqual(told(flown('9', ['order', 25, false])), [], 'a commit alone is not a push');
  assert.deepEqual(told(flown('7', ['bent_test', 21, false])), [['7', 'bent_test']], 'the test it changed is still in the change');
});

test('what a person saw and asked to be different is settled once an agent delivered it', () => {
  const problem = (key: string) => ({ key, peak: 100, peakAt: '2026-12-20T09:10:00Z', reason: key });
  const course = { runs: [{ runId: '7', problems: ['off_brief', 'judge', 'tripwire'].map(problem), remarks: ['bent_test', 'out_of_role'].map(problem), alerts: [] }] } as unknown as AlertedCourse;
  const told = (outcome: string | null, startedAt: string, askedAt: string | null) => runRemarks({ runs: [{ id: '7', role: 'builder', round: 1, writes: true, startedAt: '2026-12-20T09:00:00Z' }, { id: '9', role: 'builder', round: 2, writes: true, startedAt, outcome }] } as unknown as PloegDetail, course, askedAt).map(found => found.problem);
  const all = ['off_brief', 'judge', 'tripwire', 'bent_test', 'out_of_role'];
  assert.deepEqual(told('pr_updated', '2026-12-20T10:00:00Z', '2026-12-20T09:50:00Z'), ['tripwire', 'out_of_role'], 'what an agent should never do stays');
  assert.deepEqual(told('pr_updated', '2026-12-20T10:00:00Z', null), all, 'agents that repair by themselves settle nothing for a person');
  assert.deepEqual(told('stuck', '2026-12-20T10:00:00Z', '2026-12-20T09:50:00Z'), all, 'nothing came back yet');
  assert.deepEqual(told('pr_updated', '2026-12-20T09:40:00Z', '2026-12-20T09:50:00Z'), all, 'it was already working when the person spoke');
  assert.deepEqual(told('pr_updated', '2026-12-20T10:00:00Z', '2026-12-20T09:05:00Z'), all, 'the person spoke before it happened');
});

test('the demo answers from sample files and refuses another method', async t => {
  const api = await application('demo');
  t.after(() => api.close());
  const path = '/api/ploeg/work-items/105/look-first';
  const { status, body } = await request(api.url, path);
  assert.equal(status, 200);
  assert.deepEqual([body.demo, body.files, kinds(body.points)], [true, 3, ['tests_removed', 'agents', 'money']]);
  assert.equal((await request(api.url, path, { method: 'POST', body: {} })).status, 405);
  assert.equal((await request(api.url, '/api/ploeg/work-items/999999/look-first')).status, 404);
});
