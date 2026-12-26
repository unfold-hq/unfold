import assert from 'node:assert/strict';
import { test } from 'node:test';
import { liveModel, moveRules, movesOf } from '../public/live/model.js';
import { quietWatch } from '../public/core/run-health.js';
import { runHealthBadge } from '../public/ploeg.js';
import { healthEntry } from '../public/live/stories/shared.js';
import { standingAnswers } from '../public/live/answers.js';
import { instruments } from '../public/live/instruments.js';
import { fixtureNow, scenarios } from '../public/live/fixtures.js';
import { liveSentence, moveWords } from '../public/live/parts.js';
import { flightLegs } from '../public/live/flight-path.js';
import { foldStrip } from '../public/live/fold-strip.js';
import { shiftDial } from '../public/live/dial.js';

const model = (name, change = input => input) => liveModel(change(scenarios[name].input()));

test('VIK-2049 reads as two attempts: six Runs lost to infrastructure faults, then one builder Run numbered from 1 inside its attempt', () => {
  const live = model('running');
  assert.deepEqual(live.attempts.map(attempt => [attempt.n, attempt.runs.length, attempt.lost]), [[1, 6, 6], [2, 1, 0]]);
  assert.deepEqual([live.running.attempt, live.running.n, live.running.role], [2, 1, 'Builder']);
  assert.deepEqual(live.roles, [{ role: 'Builder', runs: 1 }], 'Runs a machine ended are not Role work');
  assert.deepEqual(live.lost, { runs: 6, agentFailures: 0, seconds: live.time.lost });
});

test('spend is one figure: the total, the latest attempt’s share of it and what that attempt holds', () => {
  const live = model('running');
  assert.deepEqual([live.spend.usd, live.spend.attemptUsd, live.spend.budgetUsd, live.spend.share, live.spend.over, live.spend.status], [0.08, 0.08, 1, 0.08, false, 'observed']);
  const landed = model('landed');
  assert.equal(landed.spend.usd, 0.38, 'sums are rounded, never 0.37999…');
  assert.equal(landed.spend.status, 'settled');
  const over = model('nearBudget', input => { input.detail.runs[0].usage.costUsd = 1.2; return input; });
  assert.deepEqual([over.spend.share, over.spend.over], [1, true], 'the gauge clamps and the overrun is flagged');
});

test('a figure Ploeg did not report stays null and reads Not reported, never zero', () => {
  const live = model('unreported');
  assert.deepEqual([live.spend.usd, live.tokens.in, live.tokens.out], [null, null, null]);
  const markup = instruments(live);
  assert.match(markup, /Not reported/);
  assert.doesNotMatch(markup, /US\$\s0,00/);
});

test('agent time is useful time plus time lost to infrastructure faults, for every scenario', () => {
  for (const [name, scenario] of Object.entries(scenarios)) {
    const live = liveModel(scenario.input());
    assert.equal(Math.round(live.time.agent), Math.round(live.time.useful + live.time.lost), name);
    assert.ok(live.spend.share === null || (live.spend.share >= 0 && live.spend.share <= 1), name);
    assert.equal(live.attempts.flatMap(attempt => attempt.runs).length, live.runs.length, name);
  }
});

test('the running Run’s health comes from runHealth over its raw entries, in the badge’s words, and no Run working means no health', () => {
  const running = model('running');
  assert.deepEqual([running.health.health, running.health.label, running.health.deciding], ['watch', 'Watch', 'first_change'], 'without limits the clock cannot judge it, but 17 minutes without a change is long for Tests work');
  assert.deepEqual(running.health.signals.filter(signal => !signal.judged).map(signal => signal.key).sort(), ['pace', 'quiet', 'time']);
  assert.equal(running.health.reason, 'No file changed after 17 min; Tests work usually changes one by 15 min');
  assert.deepEqual([running.work.kind, running.work.source], ['tests', 'prefix']);
  assert.deepEqual([model('firstTry').health.health, model('firstTry').health.label, model('firstTry').health.glyph], ['on_track', 'On track', 'check']);
  assert.equal(model('stalled').health.health, 'watch', 'seven quiet minutes of a ten-minute idle stop');
  assert.ok((fixtureNow - model('stalled').calls.lastAt) / 1000 >= quietWatch * 600);
  assert.deepEqual([model('nearBudget').health.health, model('nearBudget').health.deciding], ['off_track', 'budget']);
  assert.deepEqual([model('run305Watch').health.health, model('run305OffTrack').health.health], ['watch', 'off_track']);
  for (const name of ['landed', 'review', 'queued', 'timeoutRetry', 'needsYou']) assert.equal(model(name).health, null, name);
});

test('given the Run row’s server entry, the live view shows exactly that health and its judge history', () => {
  const judge = { id: 'j1', runId: '1', workItemId: '190', at: new Date(fixtureNow - 60000).toISOString(), health: 'off_track', reason: 'It deleted the tests.', evidence: [4], model: 'hetzner-qwen3-8-27b', ploegAskId: 'a1', signalsHealth: 'watch', costUsd: null, costStatus: null };
  const entry = { data: { health: 'watch', combined: { health: 'off_track', source: 'judge' }, reason: 'Nothing new for 6 min; the idle stop is at 10 min', deciding: 'quiet', signals: [{ key: 'quiet', health: 'watch', judged: true, reason: 'Nothing new for 6 min; the idle stop is at 10 min' }], judge, history: [judge], judgeState: 'idle', stale: false, demo: false, asOf: new Date(fixtureNow).toISOString() } };
  const live = model('firstTry', input => ({ ...input, health: entry }));
  assert.deepEqual([live.health.health, live.health.label, live.health.source, live.health.signalsHealth, live.health.deciding], ['off_track', 'Off track', 'judge', 'watch', 'quiet']);
  assert.deepEqual(live.judgements.map(each => [each.id, each.health]), [['j1', 'off_track']]);
  assert.match(liveSentence(live).sub, /^Off track: AI judge \(advisory\): It deleted the tests\.$/);
  assert.match(runHealthBadge({ state: 'running' }, entry, fixtureNow), /Off track<\/span>/, 'the Run row says the same word');
  const unread = model('firstTry', input => ({ ...input, health: { data: null } }));
  assert.equal(unread.health.health, 'on_track', 'an entry not read yet leaves the health to the page’s own facts');
  assert.equal(healthEntry(model('landed')), null);
});

const twoRunning = (harness, transcriptRunId) => ({
  detail: {
    item: { id: '11', provider: 'clickup', externalId: 'x1', title: 'Two at once', team: 'demo', state: 'running', createdAt: new Date(fixtureNow - 900000).toISOString() },
    shifts: [{ id: '12', openedAt: new Date(fixtureNow - 850000).toISOString(), budgetUsd: 6 }],
    runs: [['22', 'analyst', 840001], ['23', 'tests', 840050]].map(([id, role, ago]) => ({ id, role, shiftId: '12', state: 'running', harness, startedAt: new Date(fixtureNow - ago).toISOString(), limits: { idleSeconds: 900, promptStartedAt: new Date(fixtureNow - ago).toISOString() } })),
  },
  transcript: [{ type: 'stage', key: 's1', at: new Date(fixtureNow - 839000).toISOString(), text: 'Harness started for role tests' }],
  entries: [{ seq: 1, at: new Date(fixtureNow - 839000).toISOString(), kind: 'stage', text: 'Harness started for role tests' }],
  transcriptRunId,
  now: fixtureNow,
});

test('with two Runs at once the live sentence speaks for the Run whose transcript it reads', () => {
  const live = liveModel(twoRunning('acp', '23'));
  assert.deepEqual([live.running.id, live.followed.id], ['23', '23'], 'not the Run that started last');
  assert.equal(liveSentence(live).head, 'Tests · Feature · Harness started for role tests');
});

test('the live sentence says what the agent does in words and leaves the shell command to the log', () => {
  assert.equal(moveWords('Re-read exact test lines: $ cd /mnt/work && sed -n 180,202p tests/PageTest.php'), 'Re-read exact test lines');
  assert.deepEqual(['$ npm test', 'Edit src/cart.ts', 'Compare US$ 5 and US$ 6', ''].map(moveWords), ['', 'Edit src/cart.ts', 'Compare US$ 5 and US$ 6', '']);
  const live = liveModel(twoRunning('acp', '23'));
  const says = title => liveSentence({ ...live, moves: [{ live: true, title, activity: 'explore' }] }).head;
  assert.equal(says('Re-read exact test lines: $ sed -n 1,9p a.php'), 'Tests · Feature · Explore: Re-read exact test lines');
  assert.equal(says('$ sed -n 1,9p a.php'), 'Tests · Feature · Explore');
});

test('a Run whose Harness reports no steps says so, with no move, no call count and no claim about changed files', () => {
  const live = liveModel(twoRunning('openhands', '23'));
  assert.deepEqual([live.moves, live.calls.total, live.transcriptKnown], [[], null, false]);
  assert.deepEqual(live.runs.map(run => run.stepless), [true, true]);
  const { head, sub } = liveSentence(live);
  assert.deepEqual([head, sub], ['Tests is working.', 'This agent reports no steps while it works; its result shows when the Run ends.']);
});

test('moves start at a stage, or after a pause without one, and remember trouble', () => {
  const at = seconds => new Date(fixtureNow + seconds * 1000).toISOString();
  const call = (seconds, extra = {}) => ({ type: 'tool', id: `c${seconds}`, at: at(seconds), title: 'Run', toolKind: 'execute', status: 'completed', input: 'ls', paths: [], ...extra });
  const moves = movesOf([
    call(0), call(30), call(30 + moveRules.moveGap + 1, { input: 'C-c' }),
    { type: 'stage', at: at(400), text: 'Write the change' }, call(401, { toolKind: 'edit', status: 'failed' }),
  ], { now: fixtureNow + 500000, live: true });
  assert.deepEqual(moves.map(move => [move.title, move.calls.length, move.trouble, move.live]), [['Run', 2, false, false], ['Run', 1, true, false], ['Write the change', 1, true, true]]);
  assert.deepEqual(moves.map(move => Math.round(move.seconds)), [30 + moveRules.moveGap + 1, 400 - 30 - moveRules.moveGap - 1, 100]);
});

test('the stages say where the Work Item stands and who acts', () => {
  const at = name => Object.fromEntries(model(name).stages.map(stage => [stage.id, [stage.status, stage.tone]]));
  assert.deepEqual(at('queued').wait, ['current', 'neutral']);
  assert.deepEqual(at('running').build, ['current', 'live']);
  assert.deepEqual([at('review').pr[0], at('review').review], ['done', ['current', 'review']]);
  assert.deepEqual(at('needsYou').build, ['current', 'attention']);
  assert.deepEqual(Object.values(at('landed')).map(([status]) => status), ['done', 'done', 'done', 'done', 'done', 'done', 'unknown'], 'production is not tracked, so it is not claimed');
});

test('the stages say how long building, the pull request and your review took, and your review only counts up', () => {
  const minutes = times => Object.fromEntries(Object.entries(times).map(([id, leg]) => [id, leg && [Math.round(leg.seconds / 60), leg.to === null]]));
  assert.deepEqual(minutes(model('review').stageTimes), { build: [23, false], pr: [7, false], review: [24, true] });
  assert.deepEqual(minutes(model('landed').stageTimes), { build: [29, false], pr: [40, false], review: [50, false] });
  assert.deepEqual(minutes(model('running').stageTimes), { build: null, pr: null, review: null }, 'a stage not reached has no time');
  const asked = model('review', input => { input.detail.events = [{ id: '1', at: new Date(fixtureNow - 10 * 60000).toISOString(), actor: 'ploegd', action: 'work_item.awaiting_review', workItemId: '190', team: 'bronze', detail: {} }]; return input; });
  assert.deepEqual(minutes(asked.stageTimes).review, [10, true], 'Ploeg’s own event marks when your review began');
  const notes = [...foldStrip(model('review')).matchAll(/lv-fold-note">([^<]*)/g)].map(match => match[1]);
  assert.ok(notes.includes('23 min') && notes.includes('#812 · 7 min') && notes.includes('ready for 24 min'), notes.join(' | '));
});

test('an estimate appears only when the caller passes one', () => {
  const review = live => standingAnswers(live).find(answer => answer.id === 'review');
  assert.equal(review(model('running')).source, 'none');
  assert.match(review(model('running')).answer, /no estimate/);
  assert.equal(review(model('stress')).source, 'estimate');
  assert.equal(review(model('review')).source, 'record');
});

test('the model is deterministic for the same input and moment', () => {
  for (const name of Object.keys(scenarios)) assert.deepEqual(model(name), model(name), name);
});

test('AI judge verdicts in the shape the shadow judge stores only raise the health', () => {
  const hijacked = model('hijacked');
  assert.deepEqual(hijacked.judgements.map(entry => [entry.runId, entry.health, entry.evidence.length]), [['1', 'watch', 2], ['1', 'off_track', 4]]);
  assert.deepEqual([hijacked.health.health, hijacked.health.deciding, hijacked.health.source], ['off_track', 'tripwire', 'signals'], 'a high tripwire already says off track');
  assert.match(hijacked.health.reason, /^Tripwire \d+ (s|min) ago: wrote orders for agents into the repository \(and 6 more\)$/);
  const watch = model('judgeDrifting');
  assert.deepEqual([watch.health.health, watch.health.source, watch.health.signalsHealth], ['watch', 'judge', 'on_track']);
  const raised = model('judgeRaises');
  assert.deepEqual([raised.health.health, raised.health.label, raised.health.source, raised.running?.state], ['off_track', 'Off track', 'judge', 'running'], 'the Run keeps running');
  const verdict = (health, minutes = -1, extra = {}) => ({ id: `v${minutes}`, at: new Date(fixtureNow + minutes * 60000).toISOString(), runId: '1', health, reason: 'Left the brief.', evidence: [3], model: 'hetzner-qwen3-8-27b', ...extra });
  const later = model('firstTry', input => ({ ...input, judgements: [verdict('off_track', -2), verdict('on_track', -1)] }));
  assert.equal(later.health.health, 'on_track', 'only the latest verdict counts');
  const lowered = model('nearBudget', input => ({ ...input, judgements: [verdict('on_track')] }));
  assert.deepEqual([lowered.health.health, lowered.health.judge.health, lowered.health.source], ['off_track', 'on_track', 'signals'], 'a judge never lowers');
  const malformed = model('firstTry', input => ({ ...input, judgements: [verdict('abort'), verdict('off_track', -1, { reason: ' ' }), verdict('watch', -1, { evidence: 'seq 3' })] }));
  assert.deepEqual([malformed.judgements, malformed.health.judge, malformed.health.health], [[], null, 'on_track']);
});

test('without the followed Run’s transcript nothing claims silence or counts calls', () => {
  const blind = model('firstTry', input => ({ ...input, transcript: [] }));
  assert.equal(blind.transcriptKnown, false);
  assert.equal(blind.health.signals.find(signal => signal.key === 'quiet').reason, 'Its transcript is still loading');
  assert.deepEqual(blind.health.signals.filter(signal => signal.judged).map(signal => signal.key), ['time', 'budget'], 'only the budget and the time it has run can be judged');
  assert.deepEqual([blind.calls.total, blind.calls.lastAt, blind.edits], [null, null, null]);
  const sentence = liveSentence(blind);
  assert.deepEqual([sentence.head, sentence.sub], ['Builder is working.', 'Loading its calls…']);
  assert.match(standingAnswers(blind).find(answer => answer.id === 'progress').answer, /Loading its calls/);
  assert.doesNotMatch(instruments(blind), /null|0 tool calls/);
  const known = model('firstTry', input => ({ ...input, transcript: [], transcriptKnown: true }));
  assert.deepEqual([known.transcriptKnown, known.calls.total, known.health.signals.find(signal => signal.key === 'quiet').judged], [true, 0, true]);
  const uncharted = model('firstTry', input => ({ ...input, course: null }));
  assert.equal(flightLegs(uncharted).find(leg => leg.kind === 'attempt').hops[0].shares, null, 'without a course the live hop cruises flat');
});

test('a transcript the demo or Ploeg cannot give says why, instead of asking to load it', () => {
  const input = scenarios.firstTry.input();
  const demo = liveModel({ ...input, transcript: [], transcriptKnown: false, transcriptMissing: 'demo' });
  assert.equal(demo.health.signals.find(signal => signal.key === 'tripwire').reason, 'The demo records no transcripts');
  assert.match(demo.transcriptMissing, /demo records no transcripts/);
  assert.match(liveModel({ ...input, transcript: [], transcriptKnown: false, transcriptMissing: 'unsupported' }).transcriptMissing, /does not report transcripts/);
  assert.equal(liveModel({ ...input, transcript: [], transcriptKnown: false, transcriptMissing: 'failed' }).transcriptMissing, 'Its calls could not be read.');
  assert.equal(liveModel({ ...input, transcript: [], transcriptKnown: false }).transcriptMissing, 'Loading its calls…');
  assert.equal(liveModel({ ...input, transcriptMissing: 'demo' }).transcriptMissing, null, 'a loaded transcript wins');
  assert.equal(liveModel({ ...scenarios.landed.input(), transcriptKnown: false }).transcriptMissing, null, 'nothing loads when no Run works');
});

test('a Run that waits for Claude Code reads as waiting, never as stopped', () => {
  const live = model('running', input => { Object.assign(input.detail.item, { state: 'needs_human', waitingForClient: { reason: 'start_from_claude_code', actsFor: 'op', role: 'builder', round: 1 } }); return input; });
  assert.equal(liveSentence(live).head, 'Waiting for Claude Code.');
  assert.equal(flightLegs(live).find(leg => leg.kind === 'stop').label, 'Waits for Claude Code');
  assert.match(standingAnswers(live).find(entry => entry.id === 'review').answer, /waits for Claude Code to start it/);
});

test('a stuck Run without a failure reason reads as stuck, never as a worker that stopped responding', () => {
  const stuckOnly = input => { input.detail.item.state = 'needs_human'; input.detail.runs = input.detail.runs.filter(run => run.id === '6').map(run => ({ ...run, failureReason: null })); return input; };
  const live = model('running', stuckOnly);
  const [run] = live.runs;
  assert.deepEqual([run.status, run.failure, run.machine], ['stuck', null, false]);
  assert.deepEqual([live.lost.runs, live.lost.agentFailures, live.time.lost], [0, 0, 0], 'Ploeg reported no failure, so nothing is lost to infrastructure');
  assert.deepEqual(liveSentence(live), { head: 'Stopped. It needs you.', sub: 'Ploeg stopped and asks a person to decide.', tone: 'attention' });
  assert.deepEqual(flightLegs(live).filter(leg => leg.kind === 'attempt').flatMap(leg => leg.hops.map(hop => hop.end)), ['stuck']);
  const reported = model('running', input => { input.detail.runs = input.detail.runs.filter(run => run.id === '6'); return input; });
  assert.deepEqual([reported.runs[0].status, reported.runs[0].failure.key, reported.runs[0].machine, reported.lost.runs], ['stuck', 'lease_lost', true, 1], 'a failure reason Ploeg did report still counts as infrastructure');
  const lostLease = model('running', input => { input.detail.runs = input.detail.runs.filter(run => run.id === '6').map(run => ({ ...run, outcome: 'failed' })); return input; });
  assert.deepEqual([lostLease.runs[0].status, lostLease.runs[0].machine], ['failed', true], 'a lost lease is a failed Run, not a stuck one');
});

test('work Ploeg calls done is merged only when a pull request or a merge is recorded', () => {
  const input = scenarios.landed.input();
  const bare = { ...input, detail: { ...input.detail, item: { ...input.detail.item, pullRequest: null }, runs: input.detail.runs.map(run => ({ ...run, outcome: run.outcome === 'pr_opened' || run.outcome === 'pr_updated' ? 'completed' : run.outcome })), events: [] } };
  const statuses = live => Object.fromEntries(live.stages.map(stage => [stage.id, stage.status]));
  const finished = liveModel(bare);
  assert.equal(finished.landed, false);
  assert.deepEqual(statuses(finished), { ask: 'done', wait: 'done', build: 'done', pr: 'unknown', review: 'unknown', merge: 'unknown', production: 'unknown' }, 'no stage after the build is claimed');
  assert.deepEqual(liveSentence(finished), { head: 'Finished.', sub: 'No pull request is recorded.', tone: 'neutral' });
  assert.equal(standingAnswers(finished).find(entry => entry.id === 'review').answer, 'No pull request is recorded for this Work Item.');
  assert.deepEqual(flightLegs(finished).filter(leg => leg.kind === 'stop').map(leg => [leg.label, leg.note]), [['Finished', 'No pull request']]);
  assert.equal(flightLegs(finished).some(leg => leg.parked), false, 'the plane does not park at Merge');

  const merged = liveModel({ ...bare, detail: { ...bare.detail, events: [{ id: '1', action: 'work_item.done', at: new Date(bare.now).toISOString(), detail: { reason: 'pull request merged' } }] } });
  assert.deepEqual([merged.landed, statuses(merged).merge, liveSentence(merged).head], [true, 'done', 'Landed.'], 'Ploeg said it was merged');
  assert.match(standingAnswers(liveModel(input)).find(entry => entry.id === 'review').answer, /^It is merged/);
});

test('work that a person cancelled while an agent was at it reads as cancelled, not as building, waiting or landed', () => {
  const live = model('withdrawn');
  assert.deepEqual(live.runs.map(entry => entry.status), ['cancelled']);
  assert.match(foldStrip(live), /attempt\u00a01 · withdrawn/);
  assert.match(shiftDial(live), />Withdrawn<\/text>/);
  const review = state => standingAnswers(model(state)).find(answer => answer.id === 'review').answer;
  assert.equal(review('withdrawn'), 'Not any more. Robin cancelled the Work Item. There was no pull request yet.');
  assert.deepEqual([liveSentence(live).sub, live.runs[0].said], ['Robin cancelled the Work Item. Its Runs are kept.', 'Robin cancelled the Work Item.']);
  const cost = costStatus => standingAnswers(model('withdrawn', input => ({ ...input, detail: { ...input.detail, runs: input.detail.runs.map(run => ({ ...run, costStatus })) } }))).find(answer => answer.id === 'cost').answer;
  assert.match(cost('settled'), /^US\$\s0[.,]09, settled\./);
  assert.match(cost('provisional'), /^US\$\s0[.,]09, not settled yet\./, 'nothing runs any more, so no Run has to end first');
  assert.match(review('needsYou'), /^Not yet: the agents stopped/);
});
