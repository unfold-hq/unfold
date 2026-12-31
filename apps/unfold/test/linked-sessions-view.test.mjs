import test from 'node:test';
import assert from 'node:assert/strict';
import { agentsText, attributionLine, linkedStatusLine } from '../public/core/linked-sessions.js';
import { linkedMeta, linkedSessionPage } from '../public/screens/linked-session/page.js';
import { linkedSessionsPart } from '../public/screens/work/linked.js';
import { setupSteps } from '../public/views/claude-code.js';

const now = Date.parse('2026-10-17T10:00:00.000Z');
const session = { id: 'abcd1234-session', harness: 'claude-code', harnessVersion: '2.1.301', ownerName: 'sam', mine: false, title: '<img src=x onerror=alert(1)>', repository: 'forgejo.example.org:acme/unfold.git', branch: 'feat/vik-2051-login', model: 'claude-opus-5-5', remoteUrl: '', state: 'waiting', waitingFor: 'permission_prompt', startedAt: '2026-10-17T09:00:00.000Z', lastSeenAt: '2026-10-17T09:58:00.000Z', endedAt: null, workItems: [{ id: '184', how: 'branch', linkedAt: '2026-10-17T09:00:00.000Z', linkedBy: 'sam' }], pullRequests: [], commits: [{ sha: 'a'.repeat(40), subject: 'feat: login', at: '2026-10-17T09:30:00.000Z', trailer: true, aiLines: 12, files: 2 }, { sha: 'b'.repeat(40), subject: 'docs', at: '2026-10-17T09:40:00.000Z', trailer: false, aiLines: null, files: null }], aiLines: 12, link: 'https://unfold.example.org/#linked-session/abcd1234-session', resume: 'claude --resume abcd1234-session' };

test('the Work Item page lists linked sessions with their state, owner and AI-written lines, escaped, and shows nothing when none is linked', () => {
  const html = linkedSessionsPart({ item: { id: '184' } }, { sessions: [session] }, { now });
  assert.match(html, /Agent sessions of people/);
  assert.match(html, /Waiting for its person<[\s\S]*asks for a permission/);
  assert.match(html, /12 AI-written lines in 1 commit of 2/);
  assert.match(html, /linked by its branch/);
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /linked-session-unlink/, 'someone else’s session offers no Unlink');
  assert.match(linkedSessionsPart({ item: { id: '184' } }, { sessions: [{ ...session, mine: true }] }, { now }), /linked-session-unlink/);
  assert.equal(linkedSessionsPart({ item: { id: '184' } }, { sessions: [] }, { now }), '');
  assert.equal(linkedSessionsPart({ item: { id: '184' } }, null, { now }), '');
});

test('a session page calls the cost an API-price estimate, offers resume only to its owner, and reads with no telemetry', () => {
  const telemetry = { available: true, reason: null, costUsd: 1.5, costStatus: 'estimate', tokens: { input: 1000, output: 200, cacheRead: 5000, cacheCreation: 0 }, activeSeconds: 600, events: { prompts: 4, toolResults: 30, apiRequests: 9, apiErrors: 0 }, tools: [{ name: 'Bash', count: 12 }], account: { uuid: '99bd4052', organization: '' }, dashboardUrl: 'https://grafana.example.org/d/cc?var-session=abcd' };
  const mine = linkedSessionPage({ session: { ...session, mine: true, telemetry }, now, titles: { 184: 'Fix login' } });
  assert.match(mine, /API-price estimate/);
  assert.match(mine, /A Claude plan is not billed this/);
  assert.match(mine, /claude --resume abcd1234-session/);
  assert.match(mine, /Open in Grafana/);
  assert.match(mine, /Claude account/);
  assert.match(mine, /184 · Fix login/);
  const theirs = linkedSessionPage({ session, now });
  assert.doesNotMatch(theirs, /claude --resume/);
  assert.doesNotMatch(theirs, /Telemetry/);
  assert.match(linkedSessionPage({ session: { ...session, mine: true, telemetry: { ...telemetry, available: false, reason: 'No metrics store is configured.' } }, now }), /No telemetry for this session\. No metrics store is configured\./);
  const uncosted = linkedSessionPage({ session: { ...session, mine: true, telemetry: { ...telemetry, costUsd: null, tokens: null, activeSeconds: null, reason: 'The metrics store has no Claude Code metrics for this session yet.' } }, now });
  assert.match(uncosted, /API-price estimate[\s\S]*Not known yet/, 'a session with telemetry but no cost says so instead of a zero');
  assert.doesNotMatch(uncosted, /US\$\s0,00|\$0\.00/);
  const recordedUsage = { costUsd: 7.25, tokens: { input: 1, output: 0, cacheRead: 0, cacheCreation: 0 }, observedAt: '2026-10-17T10:00:00.000Z', source: 'telemetry-estimate', costStatus: 'estimate' };
  const dropped = linkedSessionPage({ session: { ...session, mine: true, telemetry: { ...telemetry, available: false, costUsd: null, reason: 'The metrics store answered 503.' }, recordedUsage }, now });
  assert.match(dropped, /API-price estimate[\s\S]*7,25[\s\S]*Recorded by Unfold, read 2026-10-17/);
  assert.equal(attributionLine({ commits: [] }), 'No commits yet');
  assert.doesNotMatch(linkedSessionPage({ session: { ...session, harness: 'acp', resume: '', mine: true }, now }), /Resume it on your machine/, 'a session without a resume command offers none');
  const copilotPage = linkedSessionPage({ session: { ...session, harness: 'vscode-copilot', resume: '', mine: true }, now });
  assert.match(copilotPage, /VS Code Copilot/);
  assert.doesNotMatch(copilotPage, /vscode-copilot|Resume it on your machine/);
  assert.match(linkedStatusLine({ ...session, state: 'stale' }, now), /^Not heard from · last heard/);
});

test('Claude Code is connected with this address and an approval in the browser, without a token to paste', () => {
  const steps = setupSteps('https://unfold.example.org');
  assert.match(steps, /&quot;UNFOLD_URL&quot;: &quot;https:\/\/unfold\.example\.org&quot;/);
  assert.match(steps, /\/plugin install unfold@unfold/);
  assert.match(steps, /<strong>Approve<\/strong>/);
  assert.doesNotMatch(steps, /token/i);
});

test('a commit row says which agents wrote its AI lines', () => {
  assert.equal(agentsText({ main: 3, 'code-reviewer': 10 }), 'main agent 3 · code-reviewer 10');
  assert.match(agentsText(undefined), /—/);
  assert.match(linkedSessionPage({ session: { ...session, commits: [{ ...session.commits[0], agents: { 'code-reviewer': 12 } }] }, now }), /code-reviewer 12/);
});

test('a session page heads with where it stands, the way back to it and its cost, then the conversation, then what is on record', () => {
  const telemetry = { available: true, reason: null, costUsd: 1.5, tokens: null, activeSeconds: null, events: null, tools: [] };
  const mine = { ...session, mine: true };
  assert.match(linkedMeta(mine).join(''), /forgejo\.example\.org:acme\/unfold\.git @ feat\/vik-2051-login/);
  const page = linkedSessionPage({ session: { ...mine, telemetry }, now, titles: { 184: 'Fix login' }, conversation: { reachable: true, entries: [], cursor: 0 } });
  assert.match(page, /Claude Code asks for a permission[\s\S]*Resume it on your machine[\s\S]*API-price estimate[\s\S]*US\$\s1,50[\s\S]*id="linked-session-conversation"[\s\S]*id="linked-session-work"[\s\S]*id="linked-session-commits"[\s\S]*id="linked-session-about"/);
  assert.doesNotMatch(linkedSessionPage({ session, now }), /linked-session-conversation|linked-session-messages|linked-session-link|linked-session-start/, 'someone else sees what the session is, and nothing to act on');
});
