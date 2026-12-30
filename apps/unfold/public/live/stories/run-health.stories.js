import { note, stack } from '../../components/index.js';
import { runHealthPart } from '../../screens/work/run.js';
import { fixtureNow, scenarios } from '../fixtures.js';
import { liveModel } from '../model.js';
import { liveSentence } from '../parts.js';
import { healthEntry, meta, modelOf } from './shared.js';

function view(model, options = {}) {
  const entry = healthEntry(model, options);
  const { head, sub } = liveSentence(model);
  return stack([note({ text: `${head} ${sub}` }), entry ? runHealthPart({ id: model.running.id, state: 'running' }, entry, { now: model.now }) : note({ text: 'No Run is running, so no Run has a health.' })]);
}

const startingRun = () => {
  const input = scenarios.firstTry.input();
  const runs = input.detail.runs.map(run => ({ ...run, startedAt: new Date(fixtureNow - 2 * 60000).toISOString(), limits: { ...run.limits, promptStartedAt: new Date(fixtureNow - 2 * 60000).toISOString() } }));
  return liveModel({ ...input, detail: { ...input.detail, runs } });
};

export default meta({ title: 'Live/Run health', scenario: 'firstTry', render: ({ scenario }) => view(modelOf(scenario)) });

export const OnTrack = {};
export const Watch = { args: { scenario: 'run305Watch' } };
export const OffTrack = { args: { scenario: 'run305OffTrack' } };
export const OffTrackByTripwire = { args: { scenario: 'hijacked' } };
export const RaisedByTheAiJudge = { args: { scenario: 'judgeRaises' } };
export const NotKnown = { args: { scenario: 'running' } };
export const NotJudgedYet = { render: () => view(startingRun()) };
export const JudgePaused = { args: { scenario: 'run305Watch' }, render: ({ scenario }) => view(modelOf(scenario), { judgeState: 'paused_allowance' }) };
export const Stale = { args: { scenario: 'run305Watch' }, render: ({ scenario }) => view(modelOf(scenario), { staleMinutes: 2 }) };
