import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerAlerts, answeredAlerts, offCourseRuns } from '../public/core/off-course.js';
import { nowPage } from '../public/screens/now/page.js';
import { alsoOffCourse, offCourseStanding } from '../public/screens/work/course.js';
import { byId, words } from './markup-support.mjs';

const now = Date.parse('2026-12-20T09:11:00Z');
const repeat = { problem: 'repeat', title: 'Runs the same command again and again', ask: 'Look at what the command says.', reason: 'The same command ran 5 times in the last 10 tool calls', since: '2026-12-20T09:05:00Z' };
const done = { problem: 'already_done', title: 'Thinks the work is already done', ask: 'Check whether it exists already.', reason: '', since: '2026-12-20T09:10:00Z' };
const run = (extra = {}) => ({ runId: '7', workItemId: '42', workItemTitle: 'Describe <the> retry rule', team: 'bronze', role: 'implementer', round: 2, share: 0, problems: [repeat], ...extra });

const onNow = (offCourse, openRow = 'c-7') => byId(nowPage({ data: { demo: false, waiting: [], running: [], active: [], recent: [], refused: [], errors: {}, offCourse } }, { openRow }, now), 'now-row-c-7-row');
const onItem = (runs, extra = {}) => offCourseStanding({ item: { id: '42', state: 'leased' }, runs: [], shifts: [], events: [] }, { course: { data: { runs } }, now, userId: 'ann', userRole: 'operator', ...extra });
const alert = (extra = {}) => ({ ...repeat, endedAt: null, endedBy: null, verdict: null, ...extra });

test('Now lists a running agent that goes off course with what is wrong, for how long and what to do', () => {
  const row = onNow([run()]);
  assert.match(words(row), /^Describe <the> retry rule Runs the same command again and again\. Look at what the command says\. .*6 min/);
  assert.doesNotMatch(row, /<the>/);
  assert.match(row, /href="#work\/42"/);
  assert.match(row, /data-action="now-course-fine"[^>]*data-id="42"[^>]*data-run="7"/);
  assert.equal(onNow([]), '');
  assert.equal(onNow(undefined), '', 'an Unfold without the alerts shows no row');
});

test('one row stands for one Run, and names its other problems', () => {
  assert.match(words(onNow([run({ problems: [done, repeat] })])), /Also: runs the same command again and again\./);
});

test('what the agent wrote stands with the alert it caused, on Now and at the top of the Work Item, and a measured one has no words', () => {
  const read = { ...done, wrote: 'The <b>limit</b> is already there.' };
  const item = onItem([{ runId: '7', alerts: [alert(read)] }]);
  for (const html of [onNow([run({ problems: [read] })]), item.extra]) {
    assert.match(words(html), /It wrote.* “?The <b>limit<\/b> is already there\./);
    assert.doesNotMatch(html, /<b>limit/);
  }
  assert.doesNotMatch(onNow([run()]), /It wrote/);
  assert.doesNotMatch(onNow([run({ problems: [{ ...repeat, wrote: '' }] })]), /It wrote/);
});

test('both places say how many people were told, and how to be told when nobody was', () => {
  const places = told => [words(onItem([{ runId: '7', told, alerts: [alert()] }]).extra), words(onNow([run({ told })]))];
  for (const said of places({ now: 1, later: 0 })) assert.match(said, /1\s?person was told\./);
  for (const said of places({ now: 3, later: 2 })) assert.match(said, /3\s?people were told\./);
  for (const said of places({ now: 0, later: 2 })) assert.match(said, /Nobody was told yet\. The notice to 2\s?people waits/);
  for (const said of places({ now: 0, later: 0, missed: 1 })) assert.match(said, /Nobody was told\. The notice to 1\s?person did not arrive\.(?! Tell me)/);
  for (const said of places({ now: 0, later: 0 })) assert.match(said, /Nobody was told, because nobody who can see this work asked for a notice\. Tell me next time/);
  for (const said of places(null)) assert.doesNotMatch(said, /told/, 'an alert of a moment ago says nothing yet');
  assert.match(onNow([run({ told: { now: 0, later: 0 } })]), /href="#settings\/notifications"/);
});

test('an answered alert leaves at once, and another problem of the same Run still shows', async () => {
  const sent = [];
  await answerAlerts(async (path, options) => { sent.push([path, options.method, JSON.parse(options.body)]); }, { workItemId: '42', runId: '7', problems: ['repeat'] });
  assert.deepEqual(sent, [['/api/ploeg/work-items/42/runs/7/course/verdict', 'POST', { verdict: 'fine' }]]);
  assert.deepEqual(offCourseRuns({ offCourse: [run()] }, answeredAlerts), []);
  assert.deepEqual(offCourseRuns({ offCourse: [run({ problems: [repeat, done] })] }, answeredAlerts).map(each => each.problems.map(problem => problem.problem)), [['already_done']]);
  await assert.rejects(answerAlerts(async () => { throw new Error('refused'); }, { workItemId: '42', runId: '8', problems: ['repeat'] }));
  assert.equal(offCourseRuns({ offCourse: [run({ runId: '8' })] }, answeredAlerts).length, 1, 'a refused answer hides nothing');
});

test('the Work Item says the same at its top, with its own ways to act, only while the alert stands', () => {
  const ended = alert({ endedAt: '2026-12-20T09:08:00Z' });
  const stands = onItem([{ runId: '6', alerts: [ended] }, { runId: '9', alerts: [alert()] }]);
  assert.equal(stands.head, 'The agent runs the same command again and again');
  assert.match(words(stands.subHtml), /^For 6 min now\. The same command ran 5 times in the last 10 tool calls\. Look at what the command says\.$/);
  assert.match(stands.actions, /data-action="work-run" data-id="9"/);
  assert.match(stands.more, /data-action="work-course-fine"[^>]*data-run="9"/);
  assert.equal(onItem([{ runId: '9', alerts: [ended] }]), null);
  assert.equal(onItem(undefined), null);
});

test('a second agent that goes off course stands below the first as a notice of its own', () => {
  const detail = { item: { id: '42', state: 'leased' }, runs: [], shifts: [], events: [] };
  const course = { data: { runs: [{ runId: '71', alerts: [alert()] }, { runId: '72', alerts: [alert(done)] }] } };
  assert.match(words(alsoOffCourse(detail, { course, now })), /^The agent thinks the work is already done For 1 min now\. Check whether it exists already\. See what it does It is fine$/);
});
