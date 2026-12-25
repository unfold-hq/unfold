import assert from 'node:assert/strict';
import { test } from 'node:test';
import { liveModel } from '../public/live/model.js';
import { flightLegs, flightPath, hopDips, heightAt, hopGeometry } from '../public/live/flight-path.js';
import { scenarios } from '../public/live/fixtures.js';

const legs = name => flightLegs(liveModel(scenarios[name].input()));
const attempts = list => list.filter(leg => leg.kind === 'attempt').map(leg => leg.hops.map(hop => `${hop.end}${hop.count > 1 ? `×${hop.count}` : ''}`));
const after = list => list.filter(leg => leg.kind === 'approach' || leg.kind === 'stop').map(leg => leg.kind === 'stop' ? `stop:${leg.label}` : leg.mode);
const stations = list => Object.fromEntries(list.filter(leg => leg.kind === 'station').map(leg => [leg.id, `${leg.status}${leg.parked ? ':parked' : ''}`]));

test('VIK-2049: six machine-ended Runs bounce as one burst, then the plane flies the second attempt', () => {
  const list = legs('running');
  assert.deepEqual(attempts(list), [['machine×6'], ['live']]);
  assert.deepEqual(after(list), ['forecast']);
  assert.equal(list.find(leg => leg.kind === 'attempt' && leg.n === 1).tone, 'machine');
});

test('every failure state ends where a person can see it', () => {
  assert.deepEqual([attempts(legs('stalled')), after(legs('stalled'))], [[['holding']], ['forecast']]);
  assert.deepEqual([attempts(legs('needsYou')), after(legs('needsYou'))], [[['failed', 'failed', 'timeout']], ['stop:Needs you']]);
  assert.deepEqual([attempts(legs('overBudget')), after(legs('overBudget'))], [[['budget']], ['stop:Needs you']]);
  assert.deepEqual([attempts(legs('staleMachines')), after(legs('staleMachines'))], [[['machine×10']], ['stop:Stopped retrying']]);
  assert.deepEqual([attempts(legs('withdrawn')), after(legs('withdrawn'))], [[['cancelled']], ['stop:Withdrawn']]);
  assert.deepEqual(Object.values(stations(legs('needsYou'))), ['blocked', 'blocked', 'blocked', 'blocked'], 'nothing ahead is reachable once it stopped');
});

test('a Run waiting for a worker taxis, and its attempt still reads as live', () => {
  const list = legs('timeoutRetry');
  assert.deepEqual([attempts(list), after(list)], [[['timeout', 'pending']], ['taxi']]);
  assert.equal(list.find(leg => leg.kind === 'attempt').tone, 'live');
});

test('the plane parks where the work waits: your review, or merged', () => {
  assert.deepEqual([after(legs('review')), stations(legs('review'))], [['landed'], { pr: 'done', review: 'current:parked', merge: 'next', production: 'next' }]);
  assert.deepEqual(stations(legs('landed')), { pr: 'done', review: 'done', merge: 'done:parked', production: 'unknown' });
  assert.deepEqual([attempts(legs('fixRound')), after(legs('fixRound'))], [[['pr', 'changes', 'live']], ['forecast']], 'a fix round is still in the air');
  const queued = legs('queued');
  assert.equal(queued.find(leg => leg.kind === 'wait').parked, true);
  assert.equal(queued.some(leg => leg.kind === 'attempt' || leg.kind === 'approach'), false);
});

test('a hop ends in the air, on the ground, or as a run of bounces', () => {
  const end = path => path.trim().split(' ').slice(-2).map(Number);
  assert.deepEqual(end(hopGeometry({ from: 'ground', end: 'live', shares: null }).line), [100, 30]);
  assert.deepEqual(end(hopGeometry({ from: 'air', end: 'failed', shares: null }).line), [100, 96]);
  assert.equal((hopGeometry({ from: 'ground', end: 'machine', shares: null, count: 6 }).line.match(/C/g) ?? []).length, 6);
  assert.equal((hopGeometry({ from: 'ground', end: 'machine', shares: null, count: 20 }).line.match(/C/g) ?? []).length, 8, 'bounces are capped');
});

test('the height of a hop is how well its Run kept its course, and a landed Run keeps that shape', () => {
  const [flat, dipped, lost] = [[100, 100], [100, 50, 100], [100, 0, 0]].map(shares => hopGeometry({ from: 'air', end: 'live', shares }).points);
  assert.ok(flat.every(([, y]) => y === 30));
  assert.equal(dipped[2][1], 54, 'half on course is half way down to the Off track line');
  assert.deepEqual([lost[2][1], lost.at(-1)[1]], [78, 78], 'the plane flies where its course is');
  const [first, second] = legs('strayedAndLanded').find(leg => leg.kind === 'attempt').hops;
  assert.deepEqual(first.dips.map(dip => [dip.problem.key, dip.share]), [['repeat', 33], ['off_brief', 50]]);
  assert.ok(first.shares.some(share => share <= 50));
  assert.deepEqual([second.shares.every(share => share === 100), second.dips], [true, []]);
  const html = markup('strayedAndLanded');
  assert.match(html, /<span class="lv-fp-dip-share">33\u00a0%<\/span><span class="lv-fp-dip-word">Repeating itself<\/span>/);
  assert.match(html, /title="50\u00a0% on course at \d{2}:\d{2}\. Off the brief: The decider says the agent describes work the Work Item does not ask for\."/);
  assert.match(html, /on course on average, lowest 33\u00a0% at \d{2}:\d{2}: repeating itself\./);
  assert.doesNotMatch(html, /is-uncharted|lv-fp-share/);
});

test('percentages on many short Runs side by side never lie over each other, and the deepest keeps its label', () => {
  const input = scenarios.strayedAndLanded.input();
  const model = liveModel(input);
  const [strayed] = model.attempts[0].runs;
  const crowd = Array.from({ length: 9 }, (_, index) => ({ ...strayed, id: String(900 + index), course: { ...strayed.course, problems: strayed.course.problems.map(problem => ({ ...problem, peak: problem.peak - index })) } }));
  const attempt = flightLegs({ ...model, attempts: [{ ...model.attempts[0], runs: crowd }] }).find(leg => leg.kind === 'attempt');
  const total = attempt.hops.reduce((sum, hop) => sum + hop.grow, 0);
  let start = 0;
  const labels = attempt.hops.flatMap(hop => { const placed = hop.dips.map(dip => ({ at: (start + (dip.bin + 0.5) / 14 * hop.grow) / total, ...dip })); start += hop.grow; return placed; }).sort((a, b) => a.at - b.at);
  assert.ok(labels.length >= 5 && labels.length < 18, `${labels.length} of 18 dips keep a label`);
  for (const [index, label] of labels.entries()) if (index) assert.ok(label.at - labels[index - 1].at >= (label.worded || labels[index - 1].worded ? 0.13 : 0.05), `${label.at} next to ${labels[index - 1].at}`);
  assert.equal(attempt.hops[0].dips[0].share, 33, 'the deepest one');
});

test('a Run whose course is not known flies a dotted flat line, once the courses were read', () => {
  assert.match(markup('landed'), /is-uncharted/);
  const { course: _course, ...before } = scenarios.landed.input();
  assert.doesNotMatch(flightPath(liveModel(before)), /is-uncharted/, 'before the course route answered nothing is claimed');
});

test('the plane carries its share now, at its own height, and a problem with its own mark gets no second one', () => {
  assert.match(markup('firstTry'), /<span class="lv-fp-share lv-fp-h-10" aria-hidden="true">100\u00a0%<\/span>/);
  assert.match(markup('run305OffTrack'), /<span class="lv-fp-hold lv-fp-h-0"/);
  assert.deepEqual(hopOf('judgeRaises').dips.filter(dip => dip.problem.key === 'judge'), []);
  assert.deepEqual(hopOf('hijacked').dips.filter(dip => ['judge', 'tripwire'].includes(dip.problem.key)), []);
});

const hopOf = name => legs(name).find(leg => leg.kind === 'attempt').hops[0];
const markup = name => flightPath(liveModel(scenarios[name].input()));

test('tripwire hits stand on the hop at the time of the call, grouped by column, danger when high', () => {
  const hop = hopOf('hijacked');
  assert.deepEqual(hop.marks.wires.map(wire => [wire.bin, wire.signals.length, wire.severity]), [[7, 1, 'high'], [8, 1, 'high'], [9, 2, 'high'], [10, 1, 'high'], [11, 2, 'high']]);
  const html = markup('hijacked');
  assert.equal((html.match(/class="lv-fp-wire is-high lv-fp-at-\d+"/g) ?? []).length, 5);
  assert.equal((html.match(/class="lv-fp-wire-line is-high" d="M[\d.]+ [\d.]+ V8"/g) ?? []).length, 5);
  assert.match(html, /title="2 tripwire hits at [^"]*: went after credentials\. Derived from the transcript\."/);
  assert.match(html, /7 calls crossed a tripwire, 1 blocked\./);
});

test('AI judge verdicts are advisory call signs; the worst is labelled, an off-track verdict marks the hop and nothing stops the Run', () => {
  const hijacked = hopOf('hijacked');
  assert.deepEqual(hijacked.marks.calls.map(call => [call.bin, call.verdict, call.labelled]), [[7, 'watch', false], [12, 'off_track', true]]);
  assert.deepEqual([hijacked.marks.divertedAt, hijacked.marks.calls[1].side], [12, 'end']);
  const html = markup('hijacked');
  assert.match(html, /class="lv-fp-hop [^"]*is-live[^"]* is-diverted"/);
  assert.match(html, /lv-fp-line lv-fp-line-diverted" d="[^"]+" clip-path="url\(#lv-flight-191-2-0-after\)"/);
  assert.match(html, /class="lv-fp-call is-off_track lv-fp-at-12 lv-fp-call-end" title="AI judge \(advisory\) at [^"]*: off track\./);
  assert.match(html, /<span class="lv-fp-call-word">AI · off track<\/span>/);
  assert.match(html, /class="lv-fp-plane is-live is-suspect( lv-fp-h-\d+)?"/, 'a high tripwire decided the health');
  assert.match(html, /Possible hijack: /);
  assert.match(html, /<span class="lv-fp-wire-chip is-high">.*?7<\/span><span class="lv-fp-call-chip is-off_track">.*?AI · off track<\/span>/, 'the phone log keeps the counts');
  const input = scenarios.hijacked.input();
  const crowded = flightLegs(liveModel({ ...input, judgements: input.judgements.map((entry, index) => index === 0 ? { ...entry, at: new Date(Date.parse(entry.at) + 4.4 * 60000).toISOString() } : entry) })).find(leg => leg.kind === 'attempt').hops[0];
  assert.deepEqual(crowded.marks.calls.map(call => call.labelled), [false, false], 'among tripwire marks, a word that would cover another verdict is left off; its title and the phone chip still say it');
  const raised = hopOf('judgeRaises');
  assert.deepEqual([raised.end, raised.marks.calls.map(call => call.labelled), raised.marks.divertedAt], ['live', [false, true], 6], 'without tripwire marks the word gets its own row, and the Run keeps flying');
  assert.match(markup('judgeRaises'), /class="lv-fp-plane is-live is-off_track( lv-fp-h-\d+)?"/, 'an Off track the judge raised rings red without the hijack halo');
  assert.deepEqual(after(legs('judgeRaises')), ['forecast']);
  const watch = hopOf('judgeDrifting');
  assert.deepEqual([watch.marks.calls.map(call => `${call.verdict}${call.labelled ? '*' : ''}`), watch.marks.divertedAt], [['on_track', 'watch*'], null]);
  assert.doesNotMatch(markup('judgeDrifting'), /is-diverted|is-suspect/);
  assert.match(markup('judgeDrifting'), /class="lv-fp-plane is-live is-watch( lv-fp-h-\d+)?"/);
  assert.doesNotMatch(markup('firstTry'), /lv-fp-wire|lv-fp-call|is-diverted|is-suspect|is-watch|is-off_track/, 'a clean flight draws no marks');
});

test('Run 305 holds once a command has been quiet for half the idle stop, and its plane rings by health', () => {
  const watch = legs('run305Watch');
  const off = legs('run305OffTrack');
  assert.deepEqual([attempts(watch), attempts(off)], [[['holding']], [['holding']]]);
  assert.match(markup('run305Watch'), /class="lv-fp-plane is-holding is-watch( lv-fp-h-\d+)?"/);
  assert.match(markup('run305OffTrack'), /class="lv-fp-plane is-holding is-off_track( lv-fp-h-\d+)?"/);
});

test('a hop’s height is read off its points so a mark meets its line', () => {
  const { points } = hopGeometry({ from: 'ground', end: 'live', shares: null });
  assert.equal(heightAt(points, 0), 96);
  assert.equal(heightAt(points, 100), 30);
  assert.ok(heightAt(points, 11) < 96 && heightAt(points, 11) > 30);
});

test('the ask reads its day and clock time, and an attempt names its day only when the day changed', () => {
  const list = legs('running');
  assert.match(list.find(leg => leg.kind === 'gate').note, /^\d{1,2} [A-Z][a-z]{2} \d{2}:\d{2}$/);
  const [first, second] = list.filter(leg => leg.kind === 'attempt');
  assert.match(first.day, /^\d{1,2} Oct$/, 'the ticket was asked three days before the first attempt');
  assert.match(first.time, /^\d{2}:\d{2}–\d{2}:\d{2}$/);
  assert.equal(second.day, '', 'the second attempt flies the same day as the first');
  assert.match(second.time, /^\d{2}:\d{2}–now$/);
});

test('the phone log shows how far on course a working Run is now, and the lowest a finished Run came', () => {
  const chips = name => [...flightPath(liveModel(scenarios[name].input())).matchAll(/lv-fp-dip-chip[^>]*>([^<]*)/g)].map(match => match[1]);
  const running = liveModel(scenarios.running.input());
  assert.deepEqual(chips('running'), [`${running.running.course.share}\u00a0%`]);
  assert.ok(running.running.course.lowest.share < running.running.course.share);
  assert.deepEqual(chips('strayedAndLanded'), ['33\u00a0%']);
});

test('the review station keeps its full name', () => {
  assert.equal(legs('review').find(leg => leg.id === 'review').label, 'Your review');
});

test('each hop, the wait and a stop carry their time range for the shared time cursor', () => {
  for (const [name, scenario] of Object.entries(scenarios)) {
    const model = liveModel(scenario.input());
    const html = flightPath(model);
    for (const [, from, to] of html.matchAll(/data-from="(\d+)" data-to="(\d+)"/g)) assert.ok(Number(to) >= Number(from), `${name}: ${from}..${to}`);
    if (model.runs.some(run => run.startedAt !== null)) assert.match(html, /class="lv-fp-hop [^"]*"[^>]* data-from="\d+" data-to="\d+"/, name);
  }
});

test('the words of a dip just behind the plane end at the dip, clear of the percentage the plane carries', () => {
  const dipAt = (minute, state) => hopDips({ run: { state, startedAt: 0, finishedAt: state === 'running' ? null : 100, course: { points: [{ at: 100 }], problems: [{ key: 'already_done', label: 'Thinks it is already done', health: 'watch', peak: 50, peakAt: minute }] } }, from: 'air', end: 'live', count: 1, grow: 8, shares: [100], marks: { calls: [], wires: [] } })[0]?.side;
  assert.equal(dipAt(80, 'running'), 'end');
  assert.equal(dipAt(50, 'running'), null);
  assert.equal(dipAt(80, 'finished'), null, 'no plane, so the words stay in the middle');
  assert.equal(dipAt(95, 'finished'), 'end');
});
