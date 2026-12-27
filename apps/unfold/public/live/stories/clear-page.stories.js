import { reviewProof } from '../../core/review-proof.js';
import { setKnownModels } from '../../core/run-profile.js';
import { runOutcome, runState } from '../../core/states.js';
import { mergeStateView, ploegReview } from '../../ploeg.js';
import { clearPage } from '../clear-page.js';
import { workViewOf, workInputOf } from '../work-fixtures.js';
import { fixtureModels, rawEntries, scenarios } from '../fixtures.js';
import { meta } from './shared.js';

const delivered = { label: 'Delivered', body: '<div class="prose wp-prose"><p>The totals follow one rounding rule, and a test covers half a cent.</p></div>', caveat: 'Written by the builder itself. Compare it with the change.' };
const reviewed = new Set(['awaiting_review', 'done']);

function transcriptsOf(scenario, detail) {
  const source = scenarios[scenario].input();
  const last = String(detail.runs.at(-1)?.id);
  return new Map(detail.runs.map(run => {
    const id = String(run.id);
    const entries = id === last ? source.entries ?? rawEntries(source.transcript ?? []) : source.flights?.[id] ?? [];
    return [id, { data: { available: true }, entries }];
  }));
}

const runTone = run => {
  const known = run.outcome ? runOutcome(run.outcome) : runState(run.state);
  return { tone: run.failureReason ? 'danger' : known.tone, label: run.failureReason ? 'Failed' : known.label };
};

function draw({ scenario, filter }) {
  setKnownModels(fixtureModels);
  const { detail } = workInputOf(scenario);
  const view = workViewOf(scenario);
  const judges = reviewed.has(detail.item.state);
  const proof = judges ? reviewProof({ review: ploegReview(detail), merge: mergeStateView(detail.item), runs: view.live.runs, merged: view.live.landed }) : [];
  return clearPage(view, { detail, runs: detail.runs, transcripts: transcriptsOf(scenario, detail), runTone, runFacts: id => `<p>The report, the cost and the machine log of Run ${id} open here in the app.</p>`, filter, proof, delivered: judges ? delivered : null });
}

export default meta({
  title: 'Live/Clear Work Item page',
  frame: 'page',
  render: draw,
  args: { filter: 'all' },
  argTypes: { filter: { control: 'inline-radio', options: ['all', 'trouble', 'change'] } },
});

export const Running = {};
export const ErrorsOnly = { args: { scenario: 'driftRecovered', filter: 'trouble' } };
export const NeedsYou = { args: { scenario: 'needsYou' } };
export const ReadyForReview = { args: { scenario: 'review' } };
export const ReviewLoop = { args: { scenario: 'reviewLoop' } };
export const TwoAgents = { args: { scenario: 'mixedAgents' } };
export const Queued = { args: { scenario: 'queued' } };
export const Landed = { args: { scenario: 'landed' } };
export const OverBudget = { args: { scenario: 'overBudget' } };
export const Rogue = { args: { scenario: 'rogue' } };
export const Stress = { args: { scenario: 'stress' } };
