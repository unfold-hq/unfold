import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coursePanel, courseOverall, courseWord } from '../public/live/course.js';
import { liveModel } from '../public/live/model.js';
import { scenarios } from '../public/live/fixtures.js';

const model = (name, change = input => input) => liveModel(change(scenarios[name].input()));
const words = html => html.replace(/<svg.*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

test('a course reads as words: on course, drifting, coming back, off track, and how it ended', () => {
  const word = (share, trend, running = true) => courseWord({ share, trend, running });
  assert.deepEqual([word(100, 'steady'), word(80, 'worse'), word(80, 'easing'), word(80, 'steady'), word(0, 'steady'), word(null, 'steady')], ['On course', 'Drifting off course', 'Coming back on course', 'Off its line', 'Off track', 'Too early to say']);
  assert.deepEqual([word(100, 'steady', false), word(70, 'steady', false), word(0, 'steady', false)], ['Ended on course', 'Ended off its line', 'Ended off track']);
  const open = trend => courseWord({ share: 86, trend: 'easing', running: true, problems: [{ open: false, trend: 'gone' }, { open: true, trend }] });
  assert.deepEqual(['new', 'worse', 'easing', 'steady'].map(open), ['Drifting off course', 'Drifting off course', 'Coming back on course', 'Off its line'], 'the worst problem still open decides, not one that is gone');
});

test('while a Run works the panel says how far on course it is, both lanes, and what pulls it off', () => {
  const text = words(coursePanel(model('run305Watch')));
  assert.match(text, /^Course \d+ % Drifting off course \d+ of \d+ checks fine\./);
  assert.match(text, /Inside the lines 100 % Moving forward \d+ %/);
  assert.match(text, /Gone quiet A command has had no output for 6 min; the idle stop is at 10 min\. \d+ % off now (new|getting worse) since \d{2}:\d{2}/);
  assert.match(words(coursePanel(model('run305OffTrack'))), /^Course 0 % Off track/);
  const steady = words(coursePanel(model('firstTry')));
  assert.match(steady, /^Course 100 % On course \d+ of \d+ checks fine\. Inside the lines 100 % Moving forward 100 % The height of the plane is its course/);
  assert.doesNotMatch(steady, /Problems on the way/);
});

test('work that leaves the task shows in its own lane, with the judge\'s reason and when it came back', () => {
  const text = words(coursePanel(model('driftRecovered')));
  assert.match(text, /Off the task, says the AI judge It moved money formatting across five views.*? 100 % off at worst gone/);
  assert.match(text, /An AI judge also weighs the work against the task/);
});

test('after the landing the flight stays: the average over all Runs, the lowest moment and every problem with its Run', () => {
  const landed = model('strayedAndLanded');
  const overall = courseOverall(landed.runs);
  assert.deepEqual([overall.judged, overall.lowest.share, overall.lowest.run.n], [2, 33, 1]);
  assert.ok(overall.average > 60 && overall.average < 100);
  const text = words(coursePanel(landed));
  assert.match(text, /^Course \d+ % Mostly on course \d+ min[^.]* judged over 2 Runs\. Lowest 33 % at \d{2}:\d{2}, repeating itself\. This is about keeping to the task\. Whether the change is right is for the review\. Problems on the way Repeating itself/);
  assert.doesNotMatch(words(coursePanel(model('strayedAndLanded', input => ({ ...input, detail: { ...input.detail, item: { ...input.detail.item, state: 'withdrawn' } } })))), /for the review/, 'withdrawn work has no review to come');
  assert.match(text, /67 % off at worst gone Run 1 · Builder · \d{2}:\d{2} to \d{2}:\d{2}/);
  assert.match(text, /Off the brief The decider says the agent describes work the Work Item does not ask for\. 50 % off at worst gone/);
  assert.match(text, /A decider reads everything the agent writes against the task\.$/);
});

test('work with more attempts names the attempt of each problem, because every attempt starts again at Run 1', () => {
  const landed = model('strayedAndLanded');
  assert.match(words(coursePanel(landed)), / gone Run 1 · Builder · /);
  const again = { ...landed, attempts: [landed.attempts[0], { ...landed.attempts[0], n: 2 }], runs: landed.runs.map(run => ({ ...run, attempt: 2 })) };
  assert.match(words(coursePanel(again)), / gone Attempt 2, Run 1 · Builder · /);
});

test('the words after the landing follow the average, and a short dip does not make a good flight look bad', () => {
  const landed = average => coursePanel(model('strayedAndLanded', input => ({ ...input, course: { ...input.course, runs: input.course.runs.map(run => ({ ...run, average })) } })));
  assert.deepEqual([97, 90, 89, 70, 69].map(average => /lv-course-word">([^<]+)/.exec(landed(average))[1]), ['Stayed on course', 'Stayed on course', 'Mostly on course', 'Mostly on course', 'Often off its course']);
  assert.match(landed(97), /^<section class="lv-course lv-tone-success"/);
  assert.match(landed(89), /^<section class="lv-course lv-tone-attention"/);
});

test('what is only for the reviewer stands in one line while the Run works, and leaves the course alone', () => {
  const remark = { key: 'order', label: 'Shipped without testing', times: 1, from: '2026-10-17T08:31:00Z', to: null, peak: 50, peakAt: '2026-10-17T08:31:00Z', open: true, level: 40, trend: 'steady', health: 'watch', reason: 'Git push after its last change' };
  const withRemark = name => words(coursePanel(model(name, input => ({ ...input, course: { ...input.course, runs: input.course.runs.map(run => ({ ...run, remarks: [remark] })) } }))));
  assert.match(withRemark('firstTry'), /^Course 100 % On course .* For whoever reviews it: Shipped without testing \( ?since \d{2}:31\)\. This does not take the agent off its course\./);
  assert.doesNotMatch(withRemark('strayedAndLanded'), /Shipped without testing/, 'Look here first says it once the work waits for a review');
});

test('a narrow panel explains the percentages, because its flight is a list without a height', () => {
  const panel = coursePanel(model('strayedAndLanded'));
  assert.match(panel, /<span class="lv-course-as-flight">The height of the plane is its course[^<]*<\/span><span class="lv-course-as-list">The percentage on a Run is how low its course went: none when no check saw it go wrong, 0\u00a0% when a check called it off track\.<\/span>/);
});

test('once the Run is over, a problem shows what the agent wrote, as text', () => {
  const wrote = 'I will restyle the <b>login</b> page as well.';
  const panel = coursePanel(model('strayedAndLanded', input => ({ ...input, course: { ...input.course, runs: input.course.runs.map(run => ({ ...run, alerts: [{ problem: 'off_brief', wrote }] })) } })));
  assert.match(panel, /The agent wrote: <q data-private>I will restyle the &lt;b&gt;login&lt;\/b&gt; page as well\.<\/q>/);
  assert.match(words(panel), /Repeating itself (?!The agent wrote)/, 'a problem without a quote keeps its reason');
});

test('the panel says who is not reading the work against the task, and what could not be judged', () => {
  const reading = value => words(coursePanel(model('firstTry', input => ({ ...input, course: { ...input.course, reading: value, judging: false } }))));
  assert.match(reading('flag_off'), /Nobody reads what the agent writes against the task: the progress checks are off for this Team\./);
  assert.match(reading('no_decider'), /this Unfold has no decider\./);
  assert.doesNotMatch(reading('active'), /Nobody reads/);
  assert.match(words(coursePanel(model('firstTry', input => ({ ...input, course: { ...input.course, demo: true } })))), /Sample course: the demo runs no agents\./);
  assert.match(words(coursePanel(model('nearBudget'))), /Not judged: /);
  assert.match(words(coursePanel(model('landed'))), /^Course No course is known No transcript was kept\./);
});

test('no panel is drawn before the first Run or before the course was read', () => {
  assert.equal(coursePanel(model('queued')), '');
  assert.equal(coursePanel(model('firstTry', input => ({ ...input, course: null }))), '');
});
