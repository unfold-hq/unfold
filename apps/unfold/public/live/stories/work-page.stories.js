import { setKnownModels } from '../../core/run-profile.js';
import { detailMarkup } from '../../screens/work/detail.js';
import { fixtureModels, rawEntries, scenarios } from '../fixtures.js';
import { workInputOf } from '../work-fixtures.js';
import { healthEntry, meta } from './shared.js';

function transcriptsOf(scenario, detail) {
  const source = scenarios[scenario].input();
  const last = String(detail.runs.at(-1)?.id);
  return new Map(detail.runs.map(run => {
    const id = String(run.id);
    const entries = id === last ? source.entries ?? rawEntries(source.transcript ?? []) : source.flights?.[id] ?? [];
    return [id, { data: { available: true }, entries }];
  }));
}

const shownWorking = {
  data: {
    current: true,
    proof: {
      state: 'made', commit: 'b7c1f0d29a44', notChanged: 'the way an invoice is numbered', madeUp: 'the customer and both orders',
      criteria: [
        { doneWhen: 'The job finishes inside 60 minutes on the shared runner, three runs in a row', proof: '`ci-timings.test`', where: '`/pipelines`, open the last run, "41 min"', result: 'shown', seconds: 12 },
        { doneWhen: 'No test is skipped, deleted or marked flaky to get there', where: '`/pipelines`, "412 tests"', result: 'not_shown', note: '"412 tests" was not on the page' },
      ],
    },
  },
};

const shownByTests = {
  data: {
    current: true,
    proof: {
      state: 'made', commit: 'b7c1f0d29a44', note: 'No page shows this change',
      criteria: [
        { doneWhen: 'A run that is stopped halfway goes on where it was', proof: '`resumes after a stop`', result: 'not_tried', test: 'passed' },
        { doneWhen: 'A second start does nothing twice', proof: '`starts once`', result: 'not_tried', test: 'failed', note: 'expected 1 run, got 2' },
        { doneWhen: 'A slow runner does not end the run', proof: '`waits for a slow runner`', result: 'not_tried', test: 'not_run' },
      ],
    },
  },
};

function draw({ scenario, filter, shown = null, open = [] }) {
  setKnownModels(fixtureModels);
  const { live, detail, asks, context, linked, sessions } = workInputOf(scenario);
  const health = healthEntry(live);
  return detailMarkup({ shifts: [], runs: [], events: [], checkpoints: [], questions: [], ...detail }, {
    now: live.now, userId: 'u-1', userRole: 'operator', teams: ['delivery'], canCancel: true, canWrite: true, canAddContext: true, openSections: new Set(open), logFilter: filter, changeProof: shown,
    runTranscripts: transcriptsOf(scenario, detail), runHealth: health && live.running ? new Map([[String(live.running.id), health]]) : null, asks, context, linkedSessions: linked, sessions,
  });
}

export default meta({
  title: 'Live/Work Item page',
  frame: 'page',
  render: draw,
  args: { filter: 'all' },
  argTypes: { filter: { control: 'inline-radio', options: ['all', 'trouble', 'change'] } },
});

export const Running = {};
export const ErrorsOnly = { args: { scenario: 'driftRecovered', filter: 'trouble' } };
export const ChangesOnly = { args: { scenario: 'driftRecovered', filter: 'change' } };
export const NeedsYou = { args: { scenario: 'needsYou' } };
export const ReadyForReview = { args: { scenario: 'review' } };
export const SeenWorking = { args: { scenario: 'review', shown: shownWorking } };
export const ShownByItsTests = { args: { scenario: 'review', shown: shownByTests } };
export const OnRecord = { args: { scenario: 'review', open: ['work-figures', 'work-rounds', 'work-delivery', 'work-activity', 'work-tech'] } };
export const ReviewLoop = { args: { scenario: 'reviewLoop' } };
export const TwoAgents = { args: { scenario: 'mixedAgents' } };
export const Queued = { args: { scenario: 'queued' } };
export const Landed = { args: { scenario: 'landed' } };
export const OverBudget = { args: { scenario: 'overBudget' } };
export const Rogue = { args: { scenario: 'rogue' } };
export const Stress = { args: { scenario: 'stress' } };
