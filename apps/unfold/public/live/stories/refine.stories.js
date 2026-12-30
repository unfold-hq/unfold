import { page } from '../../core/ui.js';
import { comparePage } from '../../screens/refine/compare.js';
import { contractSheet } from '../../screens/refine/contract.js';
import { epicForm, storyForm, summaryForm } from '../../screens/refine/dialogs.js';
import { estimatePage } from '../../screens/refine/estimate.js';
import { materialPage } from '../../screens/refine/material.js';
import { questionsPage } from '../../screens/refine/questions.js';
import { failureNote, stepLinks, workNote } from '../../screens/refine/steps.js';
import { storiesPage } from '../../screens/refine/stories.js';
import { ticketsPage } from '../../screens/refine/tickets.js';
import { amount, onTheBoard, refinement, runs, tickets } from './refine-example.js';
import { meta } from './shared.js';

const steps = { material: materialPage, questions: questionsPage, stories: storiesPage, estimate: estimatePage, tickets: ticketsPage, compare: comparePage };
const base = { refinement, amount, tickets, runs, amounts: { [refinement.id]: amount }, readers: [], reader: '', projects: [], mayEdit: true, mayStart: true, admin: true, reads: true, filter: 'all', side: 'agency', open: new Set(), page: 'https://unfold.example.com/#refine/rf-0000000000aa/estimate' };

function draw({ step, unfolded = [], ...more }) {
  const shown = { ...base, ...more, open: new Set(unfolded) };
  return page([stepLinks(shown.refinement, step, step === 'compare' ? runs : []), workNote(shown), failureNote(shown.refinement, true), steps[step](shown)], { id: 'refine' });
}
const inDialog = body => `<div class="dialog sheet-dialog" role="dialog" aria-labelledby="confirm-title">${body}</div>`;

export default meta({ title: 'Screens/Refine', frame: 'page', render: draw });

const reading = { kind: 'read', step: 'prototype', storyId: '', startedAt: '2026-11-04T10:00:00Z', done: 3, of: 9, latest: 'A message to the technician', trail: ['Hours of a day', 'Visits of today'] };
export const Material = { args: { step: 'material' } };
export const Reading = { args: { step: 'material', telling: 'push', refinement: { ...refinement, readAt: '', work: reading } } };
export const Stopped = { args: { step: 'material', refinement: { ...refinement, failure: { kind: 'read', code: 'timeout', message: 'The model took too long to answer. What it read is kept.', at: '2026-11-04T10:00:00Z', kept: 4 } } } };
export const Questions = { args: { step: 'questions', unfolded: ['refine-people'] } };
export const Stories = { args: { step: 'stories', unfolded: ['st-2'] } };
export const Estimate = { args: { step: 'estimate', unfolded: ['estimate-e-1', 'answer-q-1'] } };
export const EstimateChanged = { args: { step: 'estimate', barShown: true, was: { ...amount, offer: { ...amount.offer, amountCents: { low: 4_640_000, high: 4_640_000 }, endsOn: '2027-06-07' } } } };
export const ForTheClient = { args: { step: 'estimate', side: 'client' } };
export const Tickets = { args: { step: 'tickets', unfolded: ['tickets-example'] } };
export const TicketsOnTheBoard = { args: { step: 'tickets', refinement: onTheBoard } };
export const MakingTickets = { args: { step: 'tickets', refinement: onTheBoard, tickets: { ...tickets, busy: true, of: 3 } } };
export const Compare = { args: { step: 'compare' } };
export const Contract = { args: {}, render: () => inDialog(contractSheet(base)) };
export const EditStory = { args: {}, render: () => inDialog(storyForm(refinement, refinement.stories[1])) };
export const EditEpic = { args: {}, render: () => inDialog(epicForm(refinement.epics[0])) };
export const EditSummary = { args: {}, render: () => inDialog(summaryForm(refinement)) };
