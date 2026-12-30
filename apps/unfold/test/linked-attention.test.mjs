import test from 'node:test';
import assert from 'node:assert/strict';
import { collisionCallout, collisionSentence, collisions, collisionsOf, isLiveSession, repositoryKey, runningRunsOf } from '../public/core/collisions.js';
import { linkedWaitReason, linkedWaitingCard, waitedSeconds, waitingLinked } from '../public/core/linked-waiting.js';
import { linkedSessionPage, linkedSessionsMarkup } from '../public/core/linked-sessions.js';
import { nowMarkup } from '../public/now.js';
import { workView } from '../public/live/work-view.js';
import { workInputOf } from '../public/live/work-fixtures.js';

const now = Date.parse('2026-10-24T10:00:00.000Z');
const ago = minutes => new Date(now - minutes * 60_000).toISOString();
const session = (id, fields = {}) => ({ id, harness: 'claude-code', ownerName: 'ryan', mine: true, title: `Session ${id}`, repository: 'https://forgejo.example.org/acme/unfold.git', branch: `feat/${id}`, state: 'working', waitingFor: '', remoteUrl: '', startedAt: ago(60), lastSeenAt: ago(2), workItems: [], commits: [], aiLines: 0, resume: `claude --resume ${id}`, ...fields });

test('a waiting session says in plain words what it waits for, and an unknown ask still reads', () => {
  assert.deepEqual(linkedWaitReason({ harness: 'claude-code', waitingFor: 'permission_prompt' }), { code: 'permission_prompt', chip: 'Approve a tool', sentence: 'Your Claude Code session waits for you to approve a tool.', fix: 'Approve or deny the tool in your terminal.' });
  assert.equal(linkedWaitReason({ harness: 'claude-code', waitingFor: 'idle_prompt' }).sentence, 'Your Claude Code session waits for your next prompt.');
  assert.equal(linkedWaitReason({ harness: 'claude-code', waitingFor: 'elicitation_dialog' }).sentence, 'Your Claude Code session asks you a question.');
  assert.equal(linkedWaitReason({ harness: 'claude-code', waitingFor: 'something_new' }).code, 'waiting');
  const cockpit = { app: 't3-code', name: 'T3 Code', url: '' };
  assert.equal(linkedWaitReason({ harness: 'codex', waitingFor: 'permission_prompt', cockpit }).fix, 'Approve or deny the tool in T3 Code.');
  assert.equal(linkedWaitReason({ harness: 'codex', waitingFor: 'agent_needs_input', cockpit }).fix, 'Answer it in T3 Code.');
  assert.equal(waitedSeconds({ lastSeenAt: ago(12) }, now), 720);
  assert.equal(waitedSeconds({ lastSeenAt: 'never' }, now), null);
});

test('Now lists only your own waiting sessions, longest wait first, never stale or someone else’s', () => {
  const sessions = [
    session('aaaaaaaa1', { state: 'waiting', waitingFor: 'idle_prompt', lastSeenAt: ago(3) }),
    session('aaaaaaaa2', { state: 'waiting', waitingFor: 'permission_prompt', lastSeenAt: ago(20) }),
    session('aaaaaaaa3', { state: 'stale', waitingFor: 'permission_prompt', lastSeenAt: ago(90) }),
    session('aaaaaaaa4', { state: 'waiting', waitingFor: 'permission_prompt', mine: false, ownerName: 'sam' }),
    session('aaaaaaaa5', { state: 'working' }),
  ];
  assert.deepEqual(waitingLinked(sessions, now).map(entry => entry.id), ['aaaaaaaa2', 'aaaaaaaa1']);
  assert.equal(waitingLinked(null, now).length, 0);
  assert.equal(linkedWaitingCard(sessions.slice(2), { now }), '');
});

test('the Now card names why each session waits, how long, and offers its page, the resume command and Claude', () => {
  const html = linkedWaitingCard([
    session('bbbbbbbb1', { state: 'waiting', waitingFor: 'permission_prompt', lastSeenAt: ago(12), title: '<b>x</b>', workItems: [{ id: '184', how: 'branch' }] }),
    session('bbbbbbbb2', { state: 'waiting', waitingFor: 'idle_prompt', lastSeenAt: ago(1), displayTitle: 'Fix the login', remoteUrl: 'https://claude.ai/code/session_0123456789' }),
  ], { now });
  assert.match(html, /Your sessions wait/);
  assert.match(html, /Your Claude Code session waits for you to approve a tool\./);
  assert.match(html, /Waiting <\/span><time[^>]*>12 min<\/time>/);
  assert.match(html, /href="#linked-session\/bbbbbbbb1"/);
  assert.match(html, /data-action="linked-session-copy"[^>]*data-text="claude --resume bbbbbbbb1"/);
  assert.match(html, /href="https:\/\/claude\.ai\/code\/session_0123456789"[^>]*>[\s\S]*Open in Claude/);
  const inCockpit = linkedWaitingCard([session('bbbbbbbb3', { state: 'waiting', waitingFor: 'permission_prompt', cockpit: { app: 't3-code', name: 'T3 Code', url: 'https://app.t3.codes/threads/env-1/thread-1' } })], { now });
  assert.match(inCockpit, /href="https:\/\/app\.t3\.codes\/threads\/env-1\/thread-1"[^>]*>[\s\S]*Open in T3 Code/);
  assert.match(html, /Fix the login/, 'a display title wins over the raw title');
  assert.match(html, /Work Item 184/);
  assert.doesNotMatch(html, /<b>x<\/b>/);
});

test('Now puts your waiting sessions above Ploeg work, and leaves them out while loading', () => {
  const data = { demo: false, waiting: [], running: [], active: [], recent: [], refused: [], errors: {} };
  const yours = '<section id="probe-yours"></section>';
  assert.match(nowMarkup({ data, since: null }, { yours }, now), /<div class="now-main"><section id="probe-yours">/);
  assert.doesNotMatch(nowMarkup({ loading: true }, { yours }, now), /probe-yours/);
});

test('repositories compare by owner and name whatever the address form', () => {
  assert.equal(repositoryKey('https://forgejo.example.org/acme/Unfold.git'), 'acme/unfold');
  assert.equal(repositoryKey('forgejo.example.org:acme/unfold.git'), 'acme/unfold');
  assert.equal(repositoryKey({ owner: 'acme', repo: 'unfold' }), 'acme/unfold');
  assert.equal(repositoryKey(''), '');
  assert.equal(repositoryKey(null), '');
  assert.equal(isLiveSession({ state: 'idle' }), true);
  assert.equal(isLiveSession({ state: 'stale' }), false);
  assert.equal(isLiveSession({ state: 'ended' }), false);
});

const detail = { item: { id: '184', target: { owner: 'acme', repo: 'unfold', baseBranch: 'development' } }, shifts: [{ id: 's1', branch: 'agent/vik-2051' }], runs: [{ id: 'r1', workItemId: '184', shiftId: 's1', role: 'builder', state: 'running' }, { id: 'r0', workItemId: '184', shiftId: 's1', role: 'builder', state: 'finished' }] };

test('the running Runs of a Work Item carry its repository and their Shift’s branch', () => {
  assert.deepEqual(runningRunsOf(detail), [{ id: 'r1', workItemId: '184', role: 'builder', repository: 'acme/unfold', branch: 'agent/vik-2051', startedAt: null, shiftOpenedAt: null }]);
  assert.deepEqual(runningRunsOf(null), []);
});

test('two live sessions, or a session and a running Run, collide on a Work Item or a branch; ended work and Runs alone do not', () => {
  const mine = session('cccccccc1', { workItems: [{ id: '184', how: 'branch' }] });
  const theirs = session('cccccccc2', { mine: false, ownerName: 'sam', workItems: [{ id: '184', how: 'explicit' }] });
  const ended = session('cccccccc3', { state: 'ended', workItems: [{ id: '184', how: 'explicit' }] });
  const found = collisions({ sessions: [mine, theirs, ended, mine], runs: runningRunsOf(detail) });
  assert.equal(found.length, 1);
  assert.equal(found[0].on, 'work-item');
  assert.deepEqual(found[0].members.map(member => `${member.kind}:${member.id}`), ['session:cccccccc1', 'session:cccccccc2', 'run:r1']);
  assert.equal(collisionSentence(found[0]), 'Your Claude Code session, sam’s Claude Code session and Ploeg’s builder Run all work Work Item 184.');
  assert.equal(collisionSentence(found[0], { sessionId: 'cccccccc2' }), 'This session, your Claude Code session and Ploeg’s builder Run all work Work Item 184.');

  const sameBranch = [session('dddddddd1', { branch: 'main' }), session('dddddddd2', { repository: 'forgejo.example.org:acme/unfold', branch: 'main', mine: false, ownerName: 'sam' })];
  const branch = collisions({ sessions: sameBranch });
  assert.deepEqual(branch.map(group => [group.on, group.repository, group.branch]), [['branch', 'acme/unfold', 'main']]);
  assert.equal(collisionSentence(branch[0], { sessionId: 'dddddddd1' }), 'This session and sam’s Claude Code session are on acme/unfold, branch main.');
  const crowded = collisions({ sessions: ['dddddddd3', 'dddddddd4', 'dddddddd5'].map(id => session(id, { branch: 'main' })) });
  assert.equal(collisionSentence(crowded[0], { sessionId: 'dddddddd3' }), 'This session and 2 of your other Claude Code sessions are on acme/unfold, branch main.');
  assert.equal(collisionSentence(crowded[0]), '3 of your Claude Code sessions are on acme/unfold, branch main.');
  assert.match(collisionCallout(crowded, { sessionId: 'dddddddd3' }), /href="#linked-session\/dddddddd4">Session dddddddd4</);
  assert.deepEqual(collisions({ sessions: [session('dddddddd6', { branch: 'main' }), ...['dddddddd7', 'dddddddd8'].map(id => session(id, { branch: 'main', state: 'idle' }))] }), [], 'an idle session edits nothing, so it never collides');

  const onRunBranch = collisions({ sessions: [session('eeeeeeee1', { branch: 'agent/vik-2051' })], runs: runningRunsOf(detail) });
  assert.deepEqual(onRunBranch.map(group => group.on), ['branch'], 'a session on the branch a Run pushes to collides even when not linked');
  assert.deepEqual(collisionsOf(onRunBranch, { workItemId: '184' }).length, 1);

  assert.deepEqual(collisions({ sessions: [mine], runs: [] }), []);
  assert.deepEqual(collisions({ sessions: [], runs: [...runningRunsOf(detail), { ...runningRunsOf(detail)[0], id: 'r2' }] }), [], 'Runs Ploeg coordinates never warn alone');
  const both = collisions({ sessions: [session('ffffffff1', { branch: 'x', workItems: [{ id: '9', how: 'explicit' }] }), session('ffffffff2', { branch: 'x', workItems: [{ id: '9', how: 'explicit' }] })] });
  assert.deepEqual(both.map(group => group.on), ['work-item'], 'one clash warns once');
  assert.deepEqual(collisionsOf(found, { sessionId: 'nobody' }), []);
});

test('the Agent sessions card and the session page warn about a collision with links to the others', () => {
  const linked = { sessions: [session('gggggggg1', { workItems: [{ id: '184', how: 'branch' }] }), session('gggggggg2', { mine: false, ownerName: 'sam', workItems: [{ id: '184', how: 'explicit' }] })] };
  const card = linkedSessionsMarkup(detail, linked, { now });
  assert.match(card, /Another agent works the same thing/);
  assert.match(card, /href="#work\/184">builder Run</);
  assert.match(card, /href="#linked-session\/gggggggg2">sam’s session: Session gggggggg2</);
  assert.doesNotMatch(linkedSessionsMarkup(detail, { sessions: [{ ...linked.sessions[0], state: 'ended' }] }, { now }), /collision-warning/);
  const clashes = collisionsOf(collisions({ sessions: linked.sessions, runs: runningRunsOf(detail) }), { sessionId: 'gggggggg1' });
  const page = linkedSessionPage(linked.sessions[0], { now, clashes });
  assert.match(page, /This session, sam’s Claude Code session and Ploeg’s builder Run all work Work Item 184\./);
  assert.doesNotMatch(page, /href="#linked-session\/gggggggg1"/, 'the page does not link to itself');
  assert.doesNotMatch(linkedSessionPage(linked.sessions[0], { now }), /collision-warning/);
});

