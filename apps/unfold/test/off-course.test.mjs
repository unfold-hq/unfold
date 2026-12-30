import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerAlerts, answeredAlerts, bearingFact, offCourseBox, offCourseCard, offCourseRuns } from '../public/core/off-course.js';

const now = Date.parse('2026-12-20T09:11:00Z');
const repeat = { problem: 'repeat', title: 'Runs the same command again and again', ask: 'Look at what the command says.', reason: 'The same command ran 5 times in the last 10 tool calls', since: '2026-12-20T09:05:00Z' };
const done = { problem: 'already_done', title: 'Thinks the work is already done', ask: 'Check whether it exists already.', reason: '', since: '2026-12-20T09:10:00Z' };
const run = (extra = {}) => ({ runId: '7', workItemId: '42', workItemTitle: 'Describe <the> retry rule', team: 'bronze', role: 'implementer', round: 2, share: 0, problems: [repeat], ...extra });

test('Now lists a running agent that goes off course with what is wrong, for how long and what to do', () => {
  const card = offCourseCard({ offCourse: [run()] }, { now });
  assert.match(card, /Going off course/);
  assert.match(card, /Describe &lt;the&gt; retry rule/);
  assert.match(card, /<strong>Runs the same command again and again\.<\/strong> Look at what the command says\./);
  assert.match(card, />6 min<\/time>/);
  assert.match(card, /On course 0\u00a0%/);
  assert.match(card, /href="#work\/42"/);
  assert.match(card, /data-action="now-course-fine"[^>]*data-id="42"[^>]*data-run="7"/);
  assert.equal(offCourseCard({ offCourse: [] }, { now }), '');
  assert.equal(offCourseCard({}, { now }), '', 'an Unfold without the alerts shows no card');
});

test('one row stands for one Run, and names its other problems', () => {
  const card = offCourseCard({ offCourse: [run({ problems: [done, repeat] })] }, { now });
  assert.equal(card.match(/now-item/g).length, 2);
  assert.match(card, /Also: runs the same command again and again\./);
});

test('what the agent wrote stands with the alert it caused, on Now and at the top of the Work Item, and a measured one has no words', () => {
  const read = { ...done, wrote: 'The <b>limit</b> is already there.' };
  const quote = /It wrote: “The &lt;b&gt;limit&lt;\/b&gt; is already there\.”/;
  assert.match(offCourseCard({ offCourse: [run({ problems: [read] })] }, { now }), quote);
  assert.match(offCourseBox([{ runId: '7', alerts: [{ ...read, endedAt: null }] }], { workItemId: '42', now }), quote);
  assert.doesNotMatch(offCourseCard({ offCourse: [run()] }, { now }), /It wrote/);
  assert.doesNotMatch(offCourseCard({ offCourse: [run({ problems: [{ ...repeat, wrote: '' }] })] }, { now }), /It wrote/);
});

test('both places say how many people were told, and how to be told when nobody was', () => {
  const box = told => offCourseBox([{ runId: '7', told, alerts: [{ ...repeat, endedAt: null }] }], { workItemId: '42', now });
  const card = (...told) => offCourseCard({ offCourse: told.map((each, index) => run({ runId: String(index), told: each })) }, { now });
  assert.match(box({ now: 1, later: 0 }), /1\u00a0person was told\./);
  assert.match(box({ now: 3, later: 2 }), /3\u00a0people were told\./);
  assert.match(box({ now: 0, later: 2 }), /Nobody was told yet\. The notice to 2\u00a0people waits/);
  assert.match(box({ now: 0, later: 0, missed: 1 }), /Nobody was told\. The notice to 1\u00a0person did not arrive\.<\/p>/);
  assert.match(box({ now: 0, later: 0 }), /Nobody was told, because nobody who can see this work asked for a notice\. <a href="#settings\/notifications">Tell me next time<\/a>/);
  assert.doesNotMatch(box(null), /told/, 'an alert of a moment ago says nothing yet');
  assert.match(card({ now: 2, later: 0 }), /<span>2\u00a0people told<\/span>/);
  assert.doesNotMatch(card({ now: 2, later: 0 }, null, { now: 0, later: 1 }), /Nobody was told/);
  assert.match(card({ now: 0, later: 0 }), /Nobody was told about this, because[^]*href="#settings\/notifications"/);
  assert.match(card({ now: 0, later: 0 }, { now: 1, later: 0 }), /Nobody was told about 1 of these/);
  assert.match(card({ now: 0, later: 0 }, { now: 0, later: 0 }), /Nobody was told about these/);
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

test('the Work Item says the same at its top, with the page\'s own ways to act, only while the alert stands', () => {
  const alert = (extra = {}) => ({ ...repeat, endedAt: null, endedBy: null, verdict: null, ...extra });
  const box = offCourseBox([{ runId: '6', alerts: [alert({ endedAt: '2026-12-20T09:08:00Z' })] }, { runId: '7', alerts: [alert()] }], { workItemId: '42', now, actions: ['<button>Leave a note</button>'] });
  assert.equal(box.match(/work-off-course/g).length, 1);
  assert.match(box, /The agent runs the same command again and again/);
  assert.match(box, /The same command ran 5 times in the last 10 tool calls\. Look at what the command says\./);
  assert.match(box, /<button>Leave a note<\/button>/);
  assert.equal(offCourseBox([{ runId: '7', alerts: [alert({ endedAt: '2026-12-20T09:08:00Z' })] }], { workItemId: '42', now }), '');
  assert.equal(offCourseBox(undefined, { workItemId: '42', now }), '');
});

test('a running row says how far its Run is on course, toned only when a check complains', () => {
  assert.equal(bearingFact(undefined), '');
  assert.doesNotMatch(bearingFact({ share: 100, health: 'on_track' }), /data-tone/);
  assert.match(bearingFact({ share: 50, health: 'watch' }), /data-tone="attention">On course 50\u00a0%/);
  assert.match(bearingFact({ share: 0, health: 'off_track' }), /data-tone="danger"/);
});
