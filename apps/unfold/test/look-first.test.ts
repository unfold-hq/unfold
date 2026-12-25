import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { User } from '../src/types.ts';
import type { PloegDetail } from '../src/ploeg.ts';
import type { WorkItemFacts } from '../src/cards/facts.ts';
import { lookFirst, type ChangedFile, type RunRemark } from '../src/review/look-first.ts';
import { LookFirstService, pathRules, runRemarks, type AlertedCourse } from '../src/review/service.ts';
import { findDeliveryPublisher } from '../src/delivery-publisher.ts';
import { lookFirstPart } from '../public/core/look-first.js';
import { application, request } from './api-support.ts';

const modified = (...paths: string[]): ChangedFile[] => paths.map(path => ({ path, status: 'modified' }));
const remark = (problem: string, extra: Partial<RunRemark> = {}): RunRemark => ({ runId: '7', role: 'implementer', round: 1, problem, at: '2026-12-20T09:00:00Z', ...extra });
const look = (files: ChangedFile[] | null, { task = 'Make the date readable', lines = 20, ci = 'success', remarks = [] as RunRemark[], rules = pathRules(undefined) } = {}) => lookFirst({ task, files, lines, ci, remarks, rules });
const kinds = (points: { kind: string }[]) => points.map(point => point.kind);
const tested = 'test/date.test.ts';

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

test('files nobody knows are never guessed', () => {
  assert.deepEqual(look(null), []);
  assert.deepEqual(kinds(look(null, { remarks: [remark('off_brief')] })), ['off_brief']);
});

const ann: User = { id: 'ann', name: 'Ann', role: 'viewer' };
const pullRequest = (extra: object = {}) => ({ forge: 'github', url: 'https://github.com/example/shop/pull/5', state: 'open', openedAt: '2026-12-20T08:00:00Z', firstSeenAt: '2026-12-20T08:00:00Z', number: 5, owner: 'Example', repo: 'shop', headSha: 'abc', additions: 10, deletions: 2, commitStatus: null, changedPaths: { headSha: 'abc', truncated: false, capturedAt: '2026-12-20T09:00:00Z', paths: [{ path: 'src/engine/core.ts', status: 'modified' }, { path: tested, status: 'modified' }] }, ...extra });

function service(pullRequests: object[], course: () => Promise<AlertedCourse> = async () => ({ runs: [] }) as unknown as AlertedCourse, runs: object[] = [{ id: '7', role: 'implementer', round: 1 }]) {
  const lines: string[] = [];
  const detail = { item: { id: '42', team: 'bronze', title: 'Make the date readable', description: '' }, runs, demo: false } as unknown as PloegDetail;
  const reader = new LookFirstService({ detail: async () => detail, workItemFacts: async () => ({ pullRequests }) as unknown as WorkItemFacts, course }, { demo: false, repositories: { 'example/shop': { rarity: { sensitivePaths: ['src/engine/**'] } } }, log: line => lines.push(line) });
  return { reader, lines };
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
  const read = async (text: string) => (await new LookFirstService({ detail, workItemFacts: facts, course: async () => ({ runs: [] }) as unknown as AlertedCourse, personNotes: async () => [{ at: '2026-12-20T09:11:00.000Z', by: 'ann', text }] }, { demo: false }).read(ann, '42')).points.map(point => [point.kind, point.asked]);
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
  assert.match(part({ files: null }), /Which files changed is not known yet/);
  assert.match(part({ files: 200, truncated: true }), /read the first 200 changed files of this change, not all of them/);
  assert.equal(lookFirstPart(null, { id: '42' }), '');
  assert.match(lookFirstPart({ data: null, error: { message: 'Ploeg did not answer.' } }, { id: '42' }), /Ploeg did not answer/);
});

test('after a repair the files count as not known until Ploeg has read the pull request again', async () => {
  const run = (id: string, startedAt: string, extra: object = {}) => ({ id, role: 'builder', round: Number(id), writes: true, startedAt, outcome: Number(id) > 1 ? 'pr_updated' : 'pr_opened', ...extra });
  const read = async (...runs: object[]) => { const { reader } = service([pullRequest({ commitStatus: { state: 'success' } })], async () => ({ runs: [{ runId: '2', problems: [{ key: 'failing_ship', peak: 50, open: true, peakAt: null }] }] }) as unknown as AlertedCourse, runs); const { files, points } = await reader.read(ann, '42'); return [files, kinds(points)]; };
  const first = run('1', '2026-12-20T07:00:00Z');
  assert.deepEqual(await read(first, run('2', '2026-12-20T10:00:00Z')), [null, ['tests_failed']], 'and what CI said was about the change before');
  assert.deepEqual(await read(first, run('2', '2026-12-20T08:30:00Z')), [2, ['marked']]);
  assert.deepEqual(await read(first, run('2', '2026-12-20T10:00:00Z', { outcome: 'no_change_needed' })), [2, ['marked']]);
});

test('a list of files from before the last push, or no pull request at all, counts as not known', async () => {
  assert.equal((await service([pullRequest({ headSha: 'def' })]).reader.read(ann, '42')).files, null);
  assert.deepEqual(await service([]).reader.read(ann, '42'), { workItemId: '42', points: [], files: null, truncated: false, headSha: '', capturedAt: null, demo: false });
});

test('a course that cannot be read costs its remarks, never the answer', async () => {
  const { reader, lines } = service([pullRequest()], async () => { throw new Error('Ploeg did not answer'); });
  assert.deepEqual(kinds((await reader.read(ann, '42')).points), ['marked']);
  assert.equal(JSON.parse(lines[0]).event, 'look_first.course_unread');
});

test('a problem counts from fifty percent off course, unless a person said it was fine', () => {
  const problem = (key: string, peak: number) => ({ key, peak, peakAt: '2026-12-20T09:00:00Z' });
  const course = { runs: [{ runId: '7', problems: [problem('off_brief', 100), problem('order', 25), problem('tripwire', 50)], alerts: [{ problem: 'off_brief', verdict: 'fine' }] }] } as unknown as AlertedCourse;
  assert.deepEqual(runRemarks({ runs: [{ id: '7', role: 'implementer', round: 1 }] } as unknown as PloegDetail, course), [{ runId: '7', role: 'implementer', round: 1, problem: 'tripwire', at: '2026-12-20T09:00:00Z' }]);
  assert.deepEqual(runRemarks({ runs: [] } as unknown as PloegDetail, null), []);
});

test('how the last push was tested is about the newest Run that wrote, and a fading problem counts from any reading', () => {
  const flown = (runId: string, ...problems: [key: string, peak: number, open: boolean][]) => ({ runId, problems: problems.map(([key, peak, open]) => ({ key, peak, open, peakAt: '2026-12-20T09:00:00Z', reason: key })), alerts: [] });
  const runs = [{ id: '7', role: 'builder', round: 1, writes: true, startedAt: '2026-12-20T09:00:00Z' }, { id: '8', role: 'reviewer', round: 1, writes: false, startedAt: '2026-12-20T09:30:00Z' }, { id: '9', role: 'builder', round: 2, writes: true, startedAt: '2026-12-20T10:00:00Z' }];
  const told = (...course: unknown[]) => runRemarks({ runs } as unknown as PloegDetail, { runs: course } as unknown as AlertedCourse).map(found => [found.runId, found.problem]);
  assert.deepEqual(told(flown('7', ['failing_ship', 50, true], ['order', 45, false]), flown('9')), [], 'the repair replaced that push');
  assert.deepEqual(told(flown('9', ['failing_ship', 50, true])), [['9', 'failing_ship']]);
  assert.deepEqual(told(flown('9', ['failing_ship', 50, false])), [], 'the tests passed afterwards');
  assert.deepEqual(told(flown('9', ['order', 45, false])), [['9', 'order']], 'a push fades from its first second');
  assert.deepEqual(told(flown('9', ['order', 25, false])), [], 'a commit alone is not a push');
  assert.deepEqual(told(flown('7', ['bent_test', 21, false])), [['7', 'bent_test']], 'the test it changed is still in the change');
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
