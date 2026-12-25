import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { attachToIssue, canUpdateIssueBody, commentOnIssue, createIssue, describeIssueTarget, issueBodyFormat, readIssueState, type TaskSourceConfig } from '../src/tasks.ts';
import { clickupComment } from '../src/task-providers/clickup.ts';
import { reportSettings } from '../src/reports.ts';

const token = 'pk_clickup-report-secret';
const body = '## What I expect here\n\nA button that opens &lt;this&gt; in my own **Claude Code**.\n\n| | |\n| --- | --- |\n| Page | [#work/184](https://unfold.example/#work/184) |\n| Pointed at | inside panel “Claude Code” |\n\nAttached: screenshot.png.\n\n_Filed with Report a problem in Unfold._\n';

type Call = { method: string; path: string; type: string; authorization?: string; body: string };

async function fakeClickUp(task: Record<string, unknown>, comments: Record<string, unknown>[] | 'refused' = []) {
  const calls: Call[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const path = req.url!.replace('/api/v2', '');
    calls.push({ method: req.method!, path, type: req.headers['content-type'] ?? '', authorization: req.headers.authorization, body: Buffer.concat(chunks).toString('latin1') });
    const answers: Record<string, unknown> = {
      'POST /list/901/task': { id: '86c0abc12', name: 'x', url: 'https://app.clickup.com/t/86c0abc12' },
      'POST /task/86c0abc12/attachment': { id: 'a1.png', url: 'https://t9.p.clickup-attachments.com/a1.png' },
      'POST /task/86c0abc12/comment': { id: 458 },
      'GET /task/86c0abc12': task,
      'GET /user': { user: { id: 77, username: 'Unfold', email: 'unfold@acme.example' } },
      ...(comments === 'refused' ? {} : { 'GET /task/86c0abc12/comment': { comments } }),
    };
    const answer = answers[`${req.method} ${path}`];
    res.writeHead(answer ? 200 : 404, { 'content-type': 'application/json' });
    res.end(JSON.stringify(answer ?? { err: 'Not found', ECODE: 'ITEM_013' }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const source: TaskSourceConfig = { id: 'feedback', name: 'Feedback', provider: 'clickup', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v2`, project: '901', repositoryId: '', executionOwner: 'interactive', token };
  return { source, calls, close: () => new Promise<void>(done => { server.closeAllConnections(); server.close(() => done()); }) };
}

const filed = { id: '86c0abc12', number: '86c0abc12', url: 'https://app.clickup.com/t/86c0abc12' };

test('Report a problem files a ClickUp task with a Markdown description and its marked-up screenshot', async t => {
  const clickup = await fakeClickUp({});
  t.after(clickup.close);
  assert.equal(issueBodyFormat(clickup.source), 'markdown');
  assert.equal(canUpdateIssueBody(clickup.source), false);
  assert.equal(describeIssueTarget(clickup.source, '901'), 'ClickUp · List 901');
  assert.deepEqual(await createIssue(clickup.source, '901', 'Missing on Work:\na button', body), filed);
  const created = clickup.calls[0];
  assert.deepEqual({ method: created.method, path: created.path, authorization: created.authorization }, { method: 'POST', path: '/list/901/task', authorization: token }, 'a personal token is the whole Authorization header');
  const sent = JSON.parse(Buffer.from(created.body, 'latin1').toString('utf8'));
  assert.deepEqual(sent, {
    name: 'Missing on Work: a button', notify_all: false,
    markdown_content: '## What I expect here\n\nA button that opens &lt;this&gt; in my own **Claude Code**.\n\n- **Page:** [#work/184](https://unfold.example/#work/184)\n- **Pointed at:** inside panel “Claude Code”\n\nAttached: screenshot.png.\n\n_Filed with Report a problem in Unfold._\n',
  });

  await attachToIssue(clickup.source, '901', filed, { name: 'screenshot.png', type: 'image/png', bytes: new Uint8Array([137, 80, 78, 71]) });
  const upload = clickup.calls[1];
  assert.equal(upload.path, '/task/86c0abc12/attachment');
  assert.match(upload.type, /^multipart\/form-data; boundary=/);
  assert.match(upload.body, /name="attachment"; filename="screenshot\.png"\r\nContent-Type: image\/png/);

  await assert.rejects(createIssue(clickup.source, 'acme/unfold', 'x', body), /numeric list/, 'a List is named by its number');
});

test('a ClickUp comment is plain text without the marks of Markdown, and notifies nobody', async t => {
  const clickup = await fakeClickUp({});
  t.after(clickup.close);
  await commentOnIssue(clickup.source, '901', filed, '**Ada** adds, from Unfold:\n\nIt says 1 &lt; 2 &amp; stops.\n');
  assert.deepEqual(JSON.parse(clickup.calls[0].body), { comment_text: 'Ada adds, from Unfold:\n\nIt says 1 < 2 & stops.', notify_all: false });
  assert.equal(clickupComment(body), 'What I expect here\n\nA button that opens <this> in my own Claude Code.\n\n- Page: #work/184 (https://unfold.example/#work/184)\n- Pointed at: inside panel “Claude Code”\n\nAttached: screenshot.png.\n\nFiled with Report a problem in Unfold.');
});

test('a filed ClickUp task is followed by its status, tags, assignees and comments', async t => {
  const open = await fakeClickUp({ id: '86c0abc12', status: { status: 'in progress', type: 'custom' }, tags: [{ name: 'needs info' }], assignees: [{ id: 5, username: 'Grace' }] }, [
    { id: '2', comment_text: 'Which browser?', user: { id: 5, username: 'Grace' }, date: '1766500000000' },
    { id: '1', comment_text: 'Ada adds, from Unfold', user: { id: 77, username: 'Unfold' }, date: '1766400000000' },
  ]);
  t.after(open.close);
  assert.deepEqual(await readIssueState(open.source, '901', filed, '1.0.0'), {
    open: true, labels: ['needs info'], assigned: true,
    comments: [
      { id: '1', author: 'Unfold', text: 'Ada adds, from Unfold', at: '2025-12-22T10:40:00.000Z', mine: true },
      { id: '2', author: 'Grace', text: 'Which browser?', at: '2025-12-23T14:26:40.000Z', mine: false },
    ],
  }, 'the oldest comment comes first, and what the token wrote is marked');

  const done = await fakeClickUp({ id: '86c0abc12', status: { status: 'complete', type: 'closed' }, date_closed: '1766500000000', tags: [], assignees: [] }, 'refused');
  t.after(done.close);
  assert.deepEqual(await readIssueState(done.source, '901', filed, '1.0.0'), { open: false, closedAt: '2025-12-23T14:26:40.000Z', labels: [], assigned: false, comments: [] }, 'a refused comment read still says that the task is closed');
});

test('reports go to a ClickUp List Unfold owns by default, or to one of their own', () => {
  const list: TaskSourceConfig = { id: 'inbox', name: 'Inbox', provider: 'clickup', baseUrl: 'https://api.clickup.com/api/v2', project: '901', repositoryId: 'shop', executionOwner: 'interactive', token };
  assert.equal(reportSettings(undefined, [list], 'live')?.project, '901');
  assert.equal(reportSettings(undefined, [{ ...list, token: undefined }], 'live'), null, 'a List read with linked accounts has no token to file with');
  assert.equal(reportSettings(undefined, [{ ...list, executionOwner: 'ploeg' }], 'live'), null, 'a List agents take work from is never the default');
  process.env.UNFOLD_TEST_REPORTS_CLICKUP = token;
  try {
    const own = { provider: 'clickup', baseUrl: 'https://api.clickup.com/api/v2', project: '902', tokenEnv: 'UNFOLD_TEST_REPORTS_CLICKUP' };
    assert.equal(reportSettings(own, [], 'live')?.project, '902');
    assert.throws(() => reportSettings({ ...own, project: 'acme/unfold' }, [], 'live'), /numeric list/);
  } finally { delete process.env.UNFOLD_TEST_REPORTS_CLICKUP; }
});
