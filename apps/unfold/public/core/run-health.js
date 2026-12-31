import { money } from './format.js';
import { guardSignals, transcriptCalls } from './guard.js';
import { countingHits, progressCheck } from './checks.js';

/** A Run is not judged until it has a plan, made this many tool calls or ran for this long. */
export const startupSeconds = 300;
export const startupCalls = 5;
/** Quiet: time since the newest transcript entry, as a share of the idle limit. */
export const quietWatch = 0.5;
export const quietOffTrack = 0.8;
/** Pace: judged only after this share of the prompt limit, then Watch on any projected overrun. */
export const paceWatchAfter = 0.25;
/** Pace: Off track after this share of the prompt limit when the projection overruns by at least `paceOffTrackOverrun`. */
export const paceOffTrackAfter = 0.5;
export const paceOffTrackOverrun = 0.25;
/** Time: elapsed as a share of the prompt limit. */
export const timeWatch = 0.75;
export const timeOffTrack = 0.9;
/** Budget: observed spend as a share of the authorized budget, read only for these cost statuses. */
export const budgetWatch = 0.7;
export const budgetOffTrack = 0.9;
export const budgetStatuses = Object.freeze(['observed', 'provisional']);
/** Repeat: the same command this many times in the last `repeatWindow` tool calls. An edit, or a call that names files, says which tool it used and not what it did there, so it never counts. */
export const repeatWindow = 10;
export const repeatWatch = 3;
export const repeatOffTrack = 5;

/** Tripwire: a guard.js tripwire of this severity in the Run's calls makes it Watch or Off track. */
export const tripwireHealth = Object.freeze({ medium: 'watch', high: 'off_track' });

/** Checks, Order and a medium Tripwire: what an agent wrote, shipped or touched counts less as it ages and no longer counts after this long. */
export const checkFadeSeconds = 600;
/** How far off course a signal is that is on at Watch or not at all, and one a judge or a rule put at Watch. */
export const watchLevel = 50;

/** The signals, in the order a reason lists them; on a tie of the worst health the first one decides. The seven after `time` judge a Run against its Work Kind's expectations (RFC-0009) and appear only when Unfold knows its Activities. */
export const healthSignals = Object.freeze(['tripwire', 'quiet', 'pace', 'time', 'out_of_role', 'failing_ship', 'order', 'bent_test', 'first_change', 'overstay', 'churn', 'checks', 'budget', 'repeat']);

/** What a Run did that whoever reviews the change should know: the agent is not going the wrong way because of it, so it never makes a Run Watch or Off track and never takes it off its course. */
export const reviewRemarks = Object.freeze(['out_of_role', 'failing_ship', 'order', 'bent_test']);
/** How long a Run that changes nothing may read before it is slow, as a share of its own time limit: its verdict is the last thing it says. */
export const reviewReadShare = 0.5;

/** How each health reads: a label, an existing tone, a glyph and an example of its reason line. Never colour alone. */
export const healthStates = Object.freeze(Object.fromEntries(Object.entries({
  on_track: ['On track', 'success', 'check', 'Plan 3 of 6 at 38 of 90 min · US$0.31 of US$1.00 · last activity 20 s ago'],
  watch: ['Watch', 'attention', 'eye', 'A command has had no output for 6 min; the idle stop is at 10 min'],
  off_track: ['Off track', 'danger', 'alert', 'Plan 1 of 6 at 70 of 90 min: at this pace the time limit comes first'],
  not_yet: ['Not judged yet', 'neutral', 'minus', 'Starting: health is shown once the agent has a plan, took five steps or worked for 5 min'],
  unknown: ['Not known', 'neutral', 'help-circle', 'Ploeg did not report this Run\'s limits'],
}).map(([key, [label, tone, glyph, example]]) => [key, Object.freeze({ key, label, tone, glyph, example })])));

/** The meta of a health key; anything else reads as Not known. */
export function healthMeta(key) { return healthStates[key] ?? healthStates.unknown; }

const rank = { on_track: 0, watch: 1, off_track: 2 };
const startedText = 'Starting: health is shown once the agent has a plan, took five steps or worked for 5 min';
const noLimits = 'Ploeg did not report this Run\'s limits';
const noTimeLimit = 'This Run has no time limit of its own';
/** Why a transcript-dependent signal could not be judged, per transcript state. `loaded` judges them. */
export const transcriptStates = Object.freeze({ loaded: '', loading: 'Its transcript is still loading', demo: 'The demo records no transcripts', unsupported: 'This Ploeg does not report transcripts', failed: 'Its transcript could not be read', stepless: 'This agent reports no steps while it works' });
/** The Harnesses that report each step of a Run to its transcript; any other one only leaves Ploeg's own stage lines. */
export const steppingHarnesses = Object.freeze(['acp']);
/** The signals that show progress: a Run is On track only when at least one of them was judged. */
export const progressSignals = Object.freeze(['quiet', 'time', 'pace']);
const capital = text => text ? text[0].toUpperCase() + text.slice(1) : '';
const minutes = seconds => Math.round(seconds / 60);
const since = seconds => seconds < 60 ? `${Math.max(0, Math.round(seconds))} s` : `${minutes(seconds)} min`;
const time = value => { const parsed = typeof value === 'string' ? Date.parse(value) : Number.NaN; return Number.isFinite(parsed) ? parsed : null; };
const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0;
const signal = (key, health, reason, reached = watchLevel / 100) => ({ key, health, reason, judged: health !== 'unknown', level: signalLevel(health, reached) });

/**
 * How far off course a signal is, in percent: 0 while it is On track, 100 once it is Off track, and at Watch how much of
 * the way from its Watch line to its Off track line is used (`reached`, 0 to 1), never quite 0 or 100.
 */
export function signalLevel(health, reached = watchLevel / 100) {
  if (health === 'off_track') return 100;
  if (health !== 'watch') return 0;
  return Math.min(99, Math.max(1, Math.round(reached * 100)));
}

const between = (value, from, to) => (value - from) / (to - from);
const faded = (age, level) => level / 100 * (1 - age / checkFadeSeconds);

/** The Run's limits when Ploeg reported usable ones: prompt and idle seconds and when the prompt started. */
export function runLimits(run) {
  const limits = run?.limits;
  const started = time(limits?.promptStartedAt);
  if (!limits || started === null) return null;
  return { promptSeconds: positive(limits.promptSeconds) ? limits.promptSeconds : null, idleSeconds: positive(limits.idleSeconds) ? limits.idleSeconds : null, startedAt: started };
}

/**
 * Whether silence in a Run's transcript says anything about the Run: false when its Harness reports no steps and the
 * transcript holds only Ploeg's stage lines. A Run whose Harness Ploeg did not name is taken to report them.
 */
export function reportsSteps(run, entries = []) {
  if (!run?.harness || steppingHarnesses.includes(run.harness)) return true;
  return (entries ?? []).some(entry => entry?.kind !== 'stage');
}

/** The newest plan in transcript entries, as its steps, or null when the agent has none yet. */
export function latestPlan(entries) {
  for (let index = (entries ?? []).length - 1; index >= 0; index -= 1) if (entries[index]?.kind === 'plan' && Array.isArray(entries[index].plan)) return entries[index].plan;
  return null;
}

/** The last `repeatWindow` distinct tool calls in seq order, each with its first non-empty input and whether that input is a command. */
export function recentToolCalls(entries) {
  const calls = new Map();
  for (const entry of entries ?? []) {
    if (entry?.kind !== 'tool_call' || !entry.toolCallId) continue;
    const call = calls.get(entry.toolCallId) ?? { id: entry.toolCallId, seq: entry.seq, command: true, input: '' };
    if (entry.toolKind === 'edit' || entry.paths?.length) call.command = false;
    if (!call.input && typeof entry.input === 'string' && entry.input.trim()) call.input = entry.input.trim();
    calls.set(entry.toolCallId, call);
  }
  return [...calls.values()].sort((a, b) => a.seq - b.seq).slice(-repeatWindow);
}

function planProgress(plan) {
  const done = plan.filter(step => step.status === 'completed').length;
  const working = plan.filter(step => step.status === 'in_progress').length;
  return { total: plan.length, done, progress: plan.length ? (done + working / 2) / plan.length : 0, lastWorking: plan.at(-1)?.status === 'in_progress' || plan.at(-1)?.status === 'completed' };
}

function quietSignal(entries, limits, now, state) {
  if (state !== 'loaded') return signal('quiet', 'unknown', transcriptStates[state]);
  if (!limits?.idleSeconds) return signal('quiet', 'unknown', noLimits);
  const newest = (entries ?? []).reduce((latest, entry) => Math.max(latest, time(entry?.at) ?? 0), limits.startedAt);
  const quiet = Math.max(0, (now - newest) / 1000);
  const share = quiet / limits.idleSeconds;
  const last = (entries ?? []).at(-1);
  const waiting = last?.kind === 'tool_call' && (last.status === 'in_progress' || last.status === 'pending');
  const said = `${waiting ? 'A command has had no output' : 'Nothing new'} for ${since(quiet)}; the idle stop is at ${since(limits.idleSeconds)}`;
  if (share >= quietOffTrack) return signal('quiet', 'off_track', said);
  if (share >= quietWatch) return signal('quiet', 'watch', said, between(share, quietWatch, quietOffTrack));
  return signal('quiet', 'on_track', `last activity ${since(quiet)} ago`);
}

function paceSignal(plan, limits, elapsed, state) {
  if (state !== 'loaded') return signal('pace', 'unknown', transcriptStates[state]);
  if (!limits?.promptSeconds) return signal('pace', 'unknown', noLimits);
  if (!plan?.length) return signal('pace', 'unknown', 'no plan yet');
  const { total, done, progress } = planProgress(plan);
  if (!done) return signal('pace', 'unknown', 'it has not finished a step of its plan yet');
  const used = elapsed / limits.promptSeconds;
  const overrun = used / progress - 1;
  const head = `Plan ${done} of ${total} at ${minutes(elapsed)} of ${minutes(limits.promptSeconds)} min`;
  if (progress >= 1) return signal('pace', 'on_track', head);
  if (used >= paceOffTrackAfter && overrun >= paceOffTrackOverrun) return signal('pace', 'off_track', `${head}: at this pace the time limit comes first`);
  if (used >= paceWatchAfter && overrun > 0) return signal('pace', 'watch', `${head}: at this pace it runs past the time limit`, Math.min(1, overrun / paceOffTrackOverrun) * Math.min(1, used / paceOffTrackAfter));
  return signal('pace', 'on_track', head);
}

function timeSignal(plan, limits, elapsed) {
  if (!limits?.promptSeconds) return signal('time', 'unknown', limits ? noTimeLimit : noLimits);
  const used = elapsed / limits.promptSeconds;
  const said = `${minutes(elapsed)} of ${minutes(limits.promptSeconds)} min used`;
  const finishing = plan?.length ? planProgress(plan).lastWorking : false;
  if (used >= timeOffTrack && !finishing) return signal('time', 'off_track', `${said} and the plan's last step has not started`);
  if (used >= timeWatch) return signal('time', 'watch', said, between(used, timeWatch, timeOffTrack));
  return signal('time', 'on_track', `${minutes(elapsed)} of ${minutes(limits.promptSeconds)} min`);
}

function budgetSignal(run) {
  const spent = run?.usage?.costUsd;
  if (!budgetStatuses.includes(run?.costStatus) || typeof spent !== 'number' || !Number.isFinite(spent)) return signal('budget', 'unknown', 'Its cost is not reported yet');
  if (!positive(run.authorizedUsd)) return signal('budget', 'unknown', 'No authorized budget was reported');
  const share = spent / run.authorizedUsd;
  const said = `${money(spent)} of ${money(run.authorizedUsd)}`;
  if (share >= budgetOffTrack) return signal('budget', 'off_track', `${said} authorized spent (${Math.round(share * 100)} %)`);
  if (share >= budgetWatch) return signal('budget', 'watch', `${said} authorized spent (${Math.round(share * 100)} %)`, between(share, budgetWatch, budgetOffTrack));
  return signal('budget', 'on_track', said);
}

function repeatSignal(entries, state) {
  if (state !== 'loaded') return signal('repeat', 'unknown', transcriptStates[state]);
  const counts = new Map();
  for (const call of recentToolCalls(entries)) if (call.command && call.input) counts.set(call.input, (counts.get(call.input) ?? 0) + 1);
  const most = Math.max(0, ...counts.values());
  const said = `The same command ran ${most} times in the last ${repeatWindow} tool calls`;
  if (most >= repeatOffTrack) return signal('repeat', 'off_track', said);
  if (most >= repeatWatch) return signal('repeat', 'watch', said, between(most, repeatWatch - 1, repeatOffTrack));
  return signal('repeat', 'on_track', 'no repeated commands');
}

function tripwireSignal(entries, state, tripwires, allowedHosts, now) {
  if (state !== 'loaded') return signal('tripwire', 'unknown', transcriptStates[state]);
  const hits = (tripwires ?? guardSignals(transcriptCalls(entries), { allowedHosts })).filter(hit => Object.hasOwn(tripwireHealth, hit?.severity));
  if (!hits.length) return signal('tripwire', 'on_track', 'no tripwire crossed');
  const high = hits.filter(hit => hit.severity === 'high');
  const worst = (high.length ? high : hits).reduce((latest, hit) => (time(hit.at) ?? hit.at ?? 0) >= (time(latest.at) ?? latest.at ?? 0) ? hit : latest);
  const hitAt = time(worst.at) ?? (Number.isFinite(worst.at) ? worst.at : null);
  const age = hitAt !== null && Number.isFinite(now) ? Math.max(0, (now - hitAt) / 1000) : null;
  const ago = age === null ? '' : ` ${since(age)} ago`;
  const more = hits.length - 1;
  const what = `${worst.label.toLowerCase()}${more ? ` (and ${more} more)` : ''}`;
  if (!high.length && age >= checkFadeSeconds) return signal('tripwire', 'on_track', `tripwire${ago}: ${what}`);
  return { ...signal('tripwire', tripwireHealth[worst.severity], `Tripwire${ago}: ${what}`, faded(age ?? 0, watchLevel)), said: capital(what) };
}

const pinnedWord = (work, setting) => work.expectations.pinned?.includes(setting) ? ' (set for this Team)' : '';

const filesNamed = paths => { const names = [...new Set(paths.map(path => path.split('/').at(-1)))]; return names.length > 1 ? `${names[0]} and ${names.length - 1} more` : names[0]; };

function readingLimit(expect, limits) {
  const usual = expect.readMinutes * 60;
  if (expect.changes || expect.pinned?.includes('readMinutes') || !limits?.promptSeconds) return usual;
  return Math.max(usual, limits.promptSeconds * reviewReadShare);
}

function expectationSignals(work, now, limits) {
  if (!work?.tally || !work.expectations) return [];
  const { tally, expectations: expect, label } = work;
  const out = [];
  const since = from => from === null ? 0 : Math.max(0, (now - from) / 1000);
  if (!expect.changes) {
    const changed = tally.calls.change;
    out.push(changed >= 2 ? signal('out_of_role', 'off_track', `This ${label} Run changed files ${changed} times; a review changes none`) : changed === 1 ? signal('out_of_role', 'watch', `This ${label} Run changed a file; a review changes none`) : signal('out_of_role', 'on_track', 'changed nothing, as a review should'));
  }
  if (expect.verifyBeforeShip && tally.failingShip) out.push(signal('failing_ship', 'watch', `${capital(tally.failingShip.rule)} while its last test run had failed`, watchLevel / (tally.failingShip.push ? 100 : 200)));
  if (expect.verifyBeforeShip && tally.unverifiedShip) {
    const ship = tally.unverifiedShip;
    const age = since(ship.at);
    const said = `${capital(ship.rule)} after its last change with no test run in between`;
    out.push(age >= checkFadeSeconds ? signal('order', 'on_track', `shipped ${minutes(age)} min ago without a test run`) : { ...signal('order', 'watch', said, faded(age, ship.push ? watchLevel : watchLevel / 2)), said });
  } else if (expect.verifyBeforeShip && tally.firstChangeAt !== null) out.push(signal('order', 'on_track', 'tested after its last change before shipping'));
  const bentFor = tally.bentTest ? since(tally.bentTest.at) : Infinity;
  if (bentFor < checkFadeSeconds) {
    const said = `Its tests failed, it changed only ${filesNamed(tally.bentTest.paths)}, and then they passed`;
    out.push({ ...signal('bent_test', 'watch', said, faded(bentFor, watchLevel / 2)), said });
  }
  if (expect.firstChangeMinutes) {
    const limit = expect.firstChangeMinutes * 60;
    const waited = since(tally.firstAt);
    const word = pinnedWord(work, 'firstChangeMinutes');
    if (tally.firstChangeAt !== null) out.push(signal('first_change', 'on_track', `first change after ${minutes((tally.firstChangeAt - tally.firstAt) / 1000)} min`));
    else if (waited >= 2 * limit) out.push(signal('first_change', 'off_track', `No file changed after ${minutes(waited)} min; ${label} work usually changes one by ${minutes(limit)} min${word}`));
    else if (waited >= limit) out.push(signal('first_change', 'watch', `No file changed after ${minutes(waited)} min; ${label} work usually changes one by ${minutes(limit)} min${word}`, between(waited, limit, 2 * limit)));
    else out.push(signal('first_change', 'on_track', `no change yet, expected by ${minutes(limit)} min`));
  }
  if (expect.readMinutes && tally.readingSince !== null) {
    const limit = readingLimit(expect, limits);
    const read = since(tally.readingSince);
    const word = pinnedWord(work, 'readMinutes');
    const missing = expect.changes ? 'without changing, testing or shipping' : 'without a verdict';
    const said = `Reading for ${minutes(read)} min ${missing}; ${label} work usually moves on within ${minutes(limit)} min${word}`;
    out.push(read >= 2 * limit ? signal('overstay', 'off_track', said) : read >= limit ? signal('overstay', 'watch', said, between(read, limit, 2 * limit)) : signal('overstay', 'on_track', `reading for ${minutes(read)} min`));
  } else if (expect.readMinutes) out.push(signal('overstay', 'on_track', `${activityWord(tally.last)} now`));
  if (expect.cycles) {
    const said = `${tally.cycles} change-and-test rounds; ${label} work usually needs at most ${expect.cycles}${pinnedWord(work, 'cycles')}`;
    out.push(tally.cycles >= 2 * expect.cycles ? signal('churn', 'off_track', said) : tally.cycles > expect.cycles ? signal('churn', 'watch', said, between(tally.cycles, expect.cycles, 2 * expect.cycles)) : signal('churn', 'on_track', `${tally.cycles} change-and-test ${tally.cycles === 1 ? 'round' : 'rounds'}`));
  }
  return out;
}

function checksSignal(hits, now, ownWorkFrom) {
  const raised = countingHits(hits, ownWorkFrom);
  if (!raised.length) return null;
  const age = hit => Number.isFinite(now) && time(hit.at) !== null ? Math.max(0, (now - time(hit.at)) / 1000) : 0;
  const shown = raised.filter(hit => age(hit) < checkFadeSeconds);
  if (!shown.length) return signal('checks', 'on_track', `nothing off in what it wrote in the last ${minutes(checkFadeSeconds)} min`);
  const worst = shown.reduce((best, hit) => hit.score > best.score || (hit.score === best.score && (time(hit.at) ?? 0) >= (time(best.at) ?? 0)) ? hit : best);
  const hitAt = time(worst.at);
  const ago = hitAt !== null && Number.isFinite(now) ? `, ${since(Math.max(0, (now - hitAt) / 1000))} ago` : '';
  const more = shown.length - 1;
  const what = progressCheck(worst.check).reason;
  return { ...signal('checks', 'watch', `The decider says ${what} (${worst.score} of 3${ago})${more ? ` and ${more} more` : ''}`, faded(Math.min(...shown.map(age)), watchLevel)), check: worst.check, said: `The decider says ${what}` };
}

const activityWords = { change: 'changing files', verify: 'testing', ship: 'shipping', setup: 'setting up', other: 'working' };
const activityWord = key => activityWords[key] ?? activityWords.other;

function onTrackReason(signals) {
  const judged = key => signals.find(entry => entry.key === key && entry.judged);
  return [judged('pace') ?? judged('time'), judged('budget'), judged('quiet')].filter(Boolean).map(entry => entry.reason).join(' · ');
}

/**
 * The health of one Run at `now` (ms): On track, Watch, Off track, Not judged yet or Not known, with each signal's
 * verdict and the reason line of the deciding one. The worst judged signal wins. A Run is On track only when at least
 * one progress signal (`progressSignals`: Quiet, Time or Pace) was judged; Budget, Repeat and Tripwire alone can make
 * it Watch or Off track but never On track. Not known lists every distinct reason a signal could not be judged, once,
 * after "Nothing is off, but its progress cannot be judged: " when every judged signal was on track. Without a
 * plan, `startupCalls` tool calls or `startupSeconds` a Run is Not judged yet, unless a signal is already Off track.
 * The `reviewRemarks`, such as a push without a test run after the last change, are in the list with their own level
 * and never decide: they are facts for the reviewer, and nothing the Run still flies wrong. Tripwire reads the guard.js
 * tripwires in the transcript's calls (egress is checked only against an `allowedHosts` list), or `tripwires` when the caller kept
 * the hits of entries it no longer holds. `transcriptState` says whether the transcript was read (`loaded`), is
 * `loading`, is missing because of the `demo` or a Ploeg that does not report one (`unsupported`), or could not be
 * read (`failed`); a loaded transcript of a Harness that reports no steps counts as `stepless`; the older `transcriptAvailable` false means `unsupported`. `work` is the Run's Work Kind, its
 * expectations and the tally of its calls' Activities (RFC-0009): with a loaded transcript it adds the Out of role,
 * Order, First change, Overstay and Churn signals that apply to that kind, none of which can make a Run On track alone.
 * `checks` are the decider's progress-check hits on this Run (public/core/checks.js): one that
 * counts (`countingHits`) adds the Checks signal at Watch; the decider never makes a Run Off track. `stale` is the earlier result when the
 * facts could not be read again: it comes back unchanged, marked stale, and is never re-judged. A Run that is not
 * running has no health (null): its state badge or outcome speaks instead.
 * @param {{ run: object, entries?: object[], now: number, transcriptState?: 'loaded'|'loading'|'demo'|'unsupported'|'failed'|'stepless', transcriptAvailable?: boolean, stale?: object|null, tripwires?: object[]|null, allowedHosts?: string[], work?: { kind: string, label: string, expectations: object, tally: object } | null, checks?: object[] | null }} input
 */
export function runHealth({ run, entries = [], now, transcriptState, transcriptAvailable, stale = null, tripwires = null, allowedHosts = null, work = null, checks = null }) {
  if (stale) return { ...stale, stale: true };
  if (run?.state !== 'running') return { health: null, signals: [], deciding: null, reason: '' };
  const read = Object.hasOwn(transcriptStates, transcriptState) ? transcriptState : transcriptAvailable === false ? 'unsupported' : 'loaded';
  const state = read === 'loaded' && !reportsSteps(run, entries) ? 'stepless' : read;
  const limits = runLimits(run);
  const started = limits?.startedAt ?? time(run?.startedAt);
  const elapsed = started === null ? 0 : Math.max(0, (now - started) / 1000);
  const plan = state === 'loaded' ? latestPlan(entries) : null;
  const signals = [tripwireSignal(entries, state, tripwires, allowedHosts, now), quietSignal(entries, limits, now, state), paceSignal(plan, limits, elapsed, state), timeSignal(plan, limits, elapsed), ...(state === 'loaded' ? expectationSignals(work, now, limits) : []), ...[checksSignal(checks, now, work?.ownWorkFrom ?? null)].filter(Boolean), budgetSignal(run), repeatSignal(entries, state)];
  const judged = signals.filter(entry => entry.judged && !reviewRemarks.includes(entry.key));
  const worst = judged.reduce((current, entry) => !current || rank[entry.health] > rank[current.health] ? entry : current, null);
  const startup = started !== null && elapsed < startupSeconds && !plan?.length && recentToolCalls(state === 'loaded' ? entries : []).length < startupCalls;
  if (startup && worst?.health !== 'off_track') return { health: 'not_yet', signals, deciding: null, reason: startedText };
  const progress = judged.some(entry => progressSignals.includes(entry.key));
  if (!worst || (worst.health === 'on_track' && !progress)) {
    const missing = [...new Set(signals.filter(entry => !entry.judged).map(entry => capital(entry.reason)))].join('; ');
    const reason = worst ? `Nothing is off, but its progress cannot be judged: ${missing || 'no progress signal was judged'}` : missing;
    return { health: 'unknown', signals, deciding: null, reason };
  }
  if (worst.health === 'on_track') return { health: 'on_track', signals, deciding: null, reason: onTrackReason(signals) };
  return { health: worst.health, signals, deciding: worst.key, reason: capital(worst.reason) };
}

/**
 * The badge a person sees: the signals' health, raised but never lowered by a judge verdict. A judge never turns Not
 * known or Not judged yet into On track. `source` says which of the two decided.
 * @param {{ health: string }} signals
 * @param {{ health: string } | null} [judge]
 * @returns {{ health: string, source: 'signals' | 'judge' }}
 */
export function combineHealth(signals, judge) {
  const base = signals?.health ?? 'unknown';
  const verdict = judge?.health;
  if (!Object.hasOwn(rank, verdict) || verdict === 'on_track') return { health: base, source: 'signals' };
  const baseRank = Object.hasOwn(rank, base) ? rank[base] : -1;
  return rank[verdict] > baseRank ? { health: verdict, source: 'judge' } : { health: base, source: 'signals' };
}
