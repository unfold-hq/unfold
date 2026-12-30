import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detailMarkup } from '../public/screens/work/detail.js';
import { reviewProof } from '../public/core/review-proof.js';
import { earlierAttempts } from '../public/core/work-steps.js';
import { logText } from '../public/live/work-log.js';
import { actionLines } from '../public/core/action-lines.js';
import { stepRows } from '../public/screens/work/steps.js';
import { costWords } from '../public/screens/work/figures.js';
import { byId, elements, words } from './markup-support.mjs';

const day = '2026-09-20';
const at = clock => `${day}T${clock}:00Z`;
const now = Date.parse(at('12:00'));
const count = (html, pattern) => (html.match(pattern) ?? []).length;

function work({ state = 'awaiting_review', last = {}, item = {} } = {}) {
  const shift = { id: '7', workItemId: '50', team: 'delivery', branch: 'agent/vik-50', round: 1, budgetUsd: 2.5, spentUsd: 0.4, reservedUsd: 0, openedAt: at('10:00'), closedAt: state === 'leased' ? null : at('10:40'), closeReason: state === 'leased' ? '' : 'review_approved' };
  const older = { ...shift, id: '6', openedAt: at('08:00'), closedAt: at('08:31'), closeReason: 'fix_round_cap_reached' };
  const run = { workItemId: '50', team: 'delivery', state: 'finished', round: 1, expiresAt: null, summary: '', stuckReason: '', links: [], findings: '', verdict: '', failureReason: null, authorizedUsd: 1, usage: null, costStatus: 'unknown', keyAlias: null };
  return {
    item: { id: '50', provider: 'vikunja', externalId: '50', revision: 'r1', team: 'delivery', state, title: 'Fix rounding', description: '', descriptionMarkdown: 'Round **half-cent** totals.\n\n## Acceptance\n- Cart and invoice agree', url: 'https://tracker.test/tasks/50', priority: 1, attempts: 1, infraFailures: 0, nextEligibleAt: null, createdAt: at('07:55'), updatedAt: at('10:40'), target: { forge: 'forgejo', owner: 'acme', repo: 'shop', baseBranch: 'main' }, latestShift: shift, lease: null, pullRequest: { url: 'https://forge.test/acme/shop/pulls/9', number: 9, mergeState: 'clean', baseBranch: 'main', headSha: '', checkedAt: null }, ...item },
    shifts: [shift, older],
    runs: [
      { ...run, id: '14', shiftId: '7', role: 'reviewer', writes: false, outcome: 'no_change_needed', verdict: 'approve', findings: 'Looks right.', startedAt: at('10:30'), finishedAt: at('10:40'), links: ['https://forge.test/acme/shop/pulls/9'], ...last },
      { ...run, id: '13', shiftId: '7', role: 'builder', writes: true, outcome: 'pr_updated', startedAt: at('10:01'), finishedAt: at('10:30'), links: ['https://forge.test/acme/shop/pulls/9'] },
      { ...run, id: '12', shiftId: '6', role: 'builder', writes: true, outcome: 'pr_opened', startedAt: at('08:01'), finishedAt: at('08:31') },
    ],
    checkpoints: [], events: [], truncated: { shifts: false, runs: false, checkpoints: false, events: false }, demo: false, fetchedAt: at('12:00'),
  };
}

const page = (detail, extra = {}) => detailMarkup(detail, { lane: 'needs_human', team: '', detailId: '50', listHref: '#work', canCancel: true, canWrite: true, sessions: [], userId: 'u1', now, ...extra });

test('the page opens with what waits for you and the button that fits, once', () => {
  const html = page(work());
  assert.match(words(html), /Ready for your review .*Open pull request #9/);
  assert.equal(count(html, /href="https:\/\/forge\.test\/acme\/shop\/pulls\/9"[^>]*>[^]*?Open pull request #9/g), 1);
  assert.equal(count(html, /data-action="work-send-back"/g), 1);
  assert.ok(html.indexOf('Ready for your review') < html.indexOf('class="timed-steps'), 'the agents’ steps follow it');
  assert.doesNotMatch(words(html), /undefined|NaN/);
});

test('a viewer reads where it stands and gets no button to send it back', () => {
  assert.doesNotMatch(page(work(), { canWrite: false, canCancel: false }), /work-send-back|work-cancel/);
});

test('every button on the page can be told apart, so the focus stays on it when the page is drawn again', () => {
  const buttons = page(work()).match(/<button[^>]*>/g).map(tag => / id="[^"]+"/.exec(tag)?.[0] ?? (tag.match(/ data-[a-z-]+="[^"]*"/g) ?? []).join(''));
  assert.deepEqual(buttons.filter((mark, index) => !mark || buttons.indexOf(mark) !== index), []);
});

test('work that stopped names the reason, offers Try again once and opens the agent that failed', () => {
  const html = page(work({ state: 'needs_human', last: { role: 'builder', writes: true, outcome: '', verdict: '', findings: '', failureReason: 'budget' } }));
  assert.match(words(html), /The pull request was closed An agent reviewer approved.*Builder: .*The log below shows where\./);
  assert.match(html, /<details[^>]* id="work-run-14"[^>]* open>/);
  assert.ok(html.indexOf('id="work-log"') < html.indexOf('id="work-proof"'), 'what happened comes before the task');
});

test('merged work says that nothing is needed and no longer asks whether it is good', () => {
  const merged = work({ state: 'done' });
  merged.events = [{ action: 'work_item.done', at: at('11:00'), detail: { reason: 'pull request merged' } }];
  merged.shifts[0].closeReason = 'merged';
  const text = words(page(merged));
  assert.match(text, /Merged Nothing is needed from you\./);
  assert.match(text, /What went in/);
  assert.doesNotMatch(text, /Is it good\?|You still decide/);
});

test('proposed work asks for an approval at the top', () => {
  const proposed = { ...work({ state: 'proposed' }), shifts: [], runs: [] };
  assert.match(page(proposed), /Waiting for your approval[^]*href="#proposed"/);
});

test('earlier attempts each get their own row with their own time, counted from one', () => {
  const [first, ...rest] = earlierAttempts(work(), now);
  assert.equal(rest.length, 0);
  assert.deepEqual([first.n, first.id, first.seconds], [1, '6', 31 * 60]);
  assert.deepEqual(first.steps.map(step => step.label), ['Waiting', 'Builder']);
  const rows = stepRows(work(), { now });
  assert.equal(elements(rows, 'ol').length, 2);
  assert.match(words(rows), /Attempt 1 .*Attempt 2 /);
});

const review = (verdict, lastReader = { id: '14', outcome: 'no_change_needed' }) => ({ verdict, lastReader, findings: [] });
const clean = { key: 'clean', title: 'No conflicts with main' };
const answers = facts => Object.fromEntries(reviewProof(facts).map(row => [row.key, [row.tone, row.answer]]));

test('what nobody reported reads as not known, never as good', () => {
  assert.deepEqual(answers({ review: review('', null), merge: { key: 'unknown' } }), { checks: ['neutral', 'Not known'], reviewer: ['neutral', 'None'], course: ['neutral', 'Not known'], merge: ['neutral', 'Not known'] });
});

test('the four answers follow the checks, the reviewer, the course and the merge', () => {
  const course = problems => [{ id: '13', role: 'builder', course: { average: 80, problems } }];
  const problem = open => ({ label: 'Off the brief', from: Date.parse(at('10:10')), open });
  assert.deepEqual(answers({ review: review('approve'), ci: { state: 'success', checks: [] }, merge: clean, runs: course([]) }), { checks: ['success', 'All passed'], reviewer: ['success', 'Approved'], course: ['success', 'Yes'], merge: ['success', 'Can go in'] });
  assert.deepEqual(answers({ review: review('request_changes'), hold: { code: 'ci_failed', fix: 'See what failed.' }, failing: ['test'], merge: { key: 'conflicted', title: 'Conflicts with main', detail: '' }, runs: course([problem(true)]) }), { checks: ['danger', 'Did not pass'], reviewer: ['attention', 'Asked for changes'], course: ['attention', 'Ended with 1 open problem'], merge: ['attention', 'Cannot go in yet'] });
  assert.equal(answers({ review: review('approve'), merge: clean, runs: course([problem(false)]) }).course[1], 'Yes, after 1 hiccup');
});

test('the cost says what the amount means, and an unreported cost is not zero', () => {
  const live = (spend, extra = {}) => ({ spend: { usd: null, budgetUsd: null, unreportedRuns: 0, over: false, ...spend }, tokens: { in: null, out: null }, runs: [{}], state: 'awaiting_review', ...extra });
  assert.equal(costWords(live({})).value, 'Not known');
  assert.match(costWords(live({ usd: 0 })).means, /normal for a model on your own hardware/);
  assert.match(costWords(live({ usd: 1.2, budgetUsd: 1, over: true })).means, /Over the budget/);
  assert.match(costWords(live({ usd: 0.2, budgetUsd: 1 })).means, /The limit was/);
  assert.match(costWords(live({ usd: 0.2, budgetUsd: 1 }, { running: {} })).means, /may cost at most/);
  assert.equal(costWords(live({ usd: 3 }), { demo: true }).value, 'Nothing', 'the demo never invents spend');
});

const call = (key, minute, extra = {}) => ({ type: 'tool', key, at: Date.parse(at(`10:0${minute}`)), toolKind: 'execute', title: '', input: 'npm test', outputs: [], paths: [], status: 'completed', ...extra });

test('a failed command is marked, and calls that only read become one line', () => {
  const read = (key, minute) => call(key, minute, { toolKind: 'read', input: '', title: 'Read a file', paths: ['src/a.ts'] });
  const lines = actionLines([read('a', 1), read('b', 2), read('c', 3), call('d', 4, { status: 'failed', outputs: ['1 failing'] })], Date.parse(at('10:06')));
  assert.deepEqual(lines.map(line => line.type), ['group', 'call']);
  assert.equal(lines[0].calls, 3);
  assert.deepEqual([lines[1].trouble, lines[1].seconds, lines[1].output], [true, 120, '1 failing']);
});

test('the copied log names every agent that started, also one without a record', () => {
  const text = logText(work(), null);
  assert.equal(count(text, /^== /gm), 3);
  assert.match(text, /^Work Item 50: Fix rounding\n/);
  assert.match(text, /No log was recorded\./);
  assert.ok(text.indexOf('Run 12') < text.indexOf('Run 13') && text.indexOf('Run 13') < text.indexOf('Run 14'));
});

test('the log as text says what each action was, with its whole command, its files and its output', () => {
  const entries = [
    { seq: 1, at: at('08:02'), kind: 'tool_call', toolCallId: 'a', title: 'bash', toolKind: 'execute', input: 'cd /w && npm test', status: 'failed' },
    { seq: 2, at: at('08:03'), kind: 'tool_output', toolCallId: 'a', text: 'fail 1' },
    { seq: 3, at: at('08:04'), kind: 'tool_call', toolCallId: 'b', title: 'Read', toolKind: 'read', paths: ['/w/src/cart/total.js'], status: 'completed' },
  ];
  const text = logText(work(), new Map([['12', { data: { available: true }, entries }]]));
  assert.match(text, /08:02:00\.000Z FAILED Ran tests \$ cd \/w && npm test\n {4}fail 1\n/);
  assert.match(text, /08:04:00\.000Z Read cart\/total\.js \/w\/src\/cart\/total\.js\n/);
});

test('a title or a role from outside is written as text', () => {
  const html = page(work({ item: { title: '<img src=x onerror=alert(1)>' }, last: { role: '<b>x</b>' } }));
  assert.doesNotMatch(html, /<img src=x|<b>x<\/b>/);
});

test('a Work Item that an Unfold session runs shows that session, its Roles and what Ploeg still says about it', () => {
  const session = {
    id: 's1', status: 'interrupted', updatedAt: at('10:20'), execution: { workItemId: '50', team: 'delivery' }, costStatus: 'observed', usage: { costUsd: 0.1 }, artifacts: [],
    runs: [{ id: 'r1', roleName: 'builder', mode: 'write', status: 'completed', startedAt: at('10:00'), finishedAt: at('10:10') }, { id: 'r2', roleName: 'reviewer', mode: 'read', status: 'running', startedAt: at('10:10') }],
  };
  const list = page(work({ state: 'needs_human' }), { sessions: [session, { ...session, id: 's2', execution: { workItemId: '51' } }] }).match(/<ul class="row-list" data-framed aria-label="Unfold sessions">[\s\S]*?Open the session/)?.[0] ?? '';
  assert.match(words(list), /The Unfold session that runs this Stopped Builder finished/);
  assert.match(words(list), /Reviewer reader Interrupted/, 'a reader that was cut off never reads as running');
  assert.match(list, /href="#session\/s1"/);
  assert.doesNotMatch(page(work()), /Unfold sessions/, 'a Work Item without a session shows no part for it');
});

test('what agents, people and the tracker wrote is marked, so a screenshot of a report blurs it', () => {
  const stuck = 'The acceptance criteria need the ledger export of last year.';
  const detail = work({ state: 'needs_human', last: { closeReason: 'run_stuck' } });
  detail.runs[0] = { ...detail.runs[0], outcome: 'stuck', verdict: '', stuckReason: stuck, findings: 'The rounding rule is in the wrong file.' };
  const open = page(detail).replace(/<(\w+)[^>]*data-private[^>]*>[\s\S]*?<\/\1>/g, '');
  for (const text of [stuck, 'The rounding rule is in the wrong file.']) assert.doesNotMatch(open, new RegExp(text), `“${text}” stands on the page without the mark`);
});
