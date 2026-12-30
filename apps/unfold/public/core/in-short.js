import { compactDuration, count, listed, money, plural } from './format.js';

const link = (href, text) => `<a href="${href}">${text}</a>`;

function mergedHead(economics, windowName) {
  if (!economics.merged) return `Nothing ${economics.ownWork?.merged ? 'agents made ' : ''}was merged in the last ${windowName}`;
  const open = economics.unsettled.runs + economics.unknown.runs > 0;
  return `${plural(economics.merged, 'piece of work was', 'pieces of work were')} merged in the last ${windowName}, for ${open ? 'at least ' : ''}${money(economics.settledUsd)}`;
}

const costSentence = ({ merged }) => merged ? 'That is what the models cost, failed attempts included.' : '';

function undoneSentence({ merged, undone }) {
  if (!undone) return '';
  return `<strong>${merged === 1 ? 'It' : `${count(undone)} of them`}</strong> ${undone === 1 ? 'was' : 'were'} undone later.`;
}

function ownWorkSentence({ merged, working }) {
  const parts = [merged ? `finished <strong>${count(merged)}</strong> themselves` : '', working ? `${merged ? '' : 'themselves '}work on <strong>${count(working)}</strong> now` : ''].filter(Boolean);
  return parts.length ? `People ${listed(parts)}. Those are not in the figures about agents.` : '';
}

function paceSentence({ workItems, agentSeconds, personSeconds }) {
  if (!workItems) return '';
  const typical = workItems === 1 ? 'Agents worked' : 'Typically agents worked';
  const waited = personSeconds < 60 ? 'It hardly waited for a person.' : `It waited <strong>${compactDuration(personSeconds)}</strong> for a person: for an answer, a review or the merge.`;
  return `${typical} <strong>${compactDuration(agentSeconds)}</strong> on ${workItems === 1 ? 'it' : 'one'}. ${waited}`;
}

function waitingSentence({ awaitingReview, needsHuman, stale }, ownWorking) {
  const undecided = Math.max(0, needsHuman - ownWorking);
  const waits = [
    awaitingReview ? link('#work?lane=awaiting_review', `${plural(awaitingReview, 'waits', 'wait')} for a review`) : '',
    undecided ? link('#work?lane=needs_human', `${plural(undecided, 'waits', 'wait')} for an answer or a decision`) : '',
    stale ? link('#work?lane=stale', `${count(stale)} stopped after failing again and again`) : '',
  ].filter(Boolean);
  return waits.length ? `Right now ${listed(waits)}.` : 'Right now nothing waits for a person.';
}

/**
 * Insights in a few sentences, for someone who pays for the work or plans it and reads no Runs. `head` is what was
 * merged and what it cost, as text. `lines` are sentences as HTML: how long agents worked on it against how long it
 * waited for a person, what people did themselves and what waits for a person now. `economics` is null while
 * it is read or when it could not be; then there is no `head`, and only what happens now is said.
 * @returns {{ head: string, lines: string[] }}
 */
export function inShort({ economics, workItems, windowName }) {
  const measured = economics ? [
    [costSentence(economics), undoneSentence(economics), economics.pace ? paceSentence(economics.pace) : ''].filter(Boolean).join(' '),
    economics.ownWork ? ownWorkSentence(economics.ownWork) : '',
    economics.truncated ? `Unfold read ${count(economics.scanned)} Work Items and stopped there, so there may be more.` : '',
  ] : [];
  return { head: economics ? mergedHead(economics, windowName) : '', lines: [...measured, waitingSentence(workItems, economics?.ownWork?.working ?? 0)].filter(Boolean) };
}
