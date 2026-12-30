import { compactDuration, count, listed, money, plural } from './format.js';

const link = (href, text) => `<a href="${href}">${text}</a>`;

function mergedSentence(economics, windowName) {
  if (!economics.merged) return `Nothing was merged in the last ${windowName}.`;
  const open = economics.unsettled.runs + economics.unknown.runs > 0;
  return `<strong>${plural(economics.merged, 'piece of work was', 'pieces of work were')} merged</strong> in the last ${windowName}, for ${open ? 'at least ' : ''}<strong>${money(economics.settledUsd)}</strong> in model use, failed attempts included.${undoneSentence(economics)}`;
}

function undoneSentence({ merged, undone }) {
  if (!undone) return '';
  return ` <strong>${merged === 1 ? 'It' : `${count(undone)} of them`}</strong> ${undone === 1 ? 'was' : 'were'} undone later.`;
}

function paceSentence({ workItems, agentSeconds, personSeconds }) {
  if (!workItems) return '';
  const typical = workItems === 1 ? 'Agents worked' : 'Typically agents worked';
  const waited = personSeconds < 60 ? 'It hardly waited for a person.' : `It waited <strong>${compactDuration(personSeconds)}</strong> for a person: for an answer, a review or the merge.`;
  return `${typical} <strong>${compactDuration(agentSeconds)}</strong> on ${workItems === 1 ? 'it' : 'one'}. ${waited}`;
}

function workingSentence({ leased, queued }) {
  const turns = queued ? link('#work?lane=queued', `${plural(queued, 'waits its', 'wait their')} turn`) : '';
  if (!leased) return turns ? `${turns}.` : '';
  return `${link('#work?lane=leased', `Agents are working on ${plural(leased, 'piece')} of work`)} now${turns ? ` and ${turns}` : ''}.`;
}

function waitingSentence({ awaitingReview, needsHuman, stale }) {
  const waits = [
    awaitingReview ? link('#work?lane=awaiting_review', `${plural(awaitingReview, 'waits', 'wait')} for a review`) : '',
    needsHuman ? link('#work?lane=needs_human', `${plural(needsHuman, 'waits', 'wait')} for an answer or a decision`) : '',
    stale ? link('#work?lane=stale', `${count(stale)} stopped after failing again and again`) : '',
  ].filter(Boolean);
  return waits.length ? `Right now ${listed(waits)}.` : 'Right now nothing waits for a person.';
}

/**
 * Insights in a few sentences, for someone who pays for the work or plans it and reads no Runs: what was merged and
 * what it cost, how long agents worked on it against how long it waited for a person, what agents work on and what waits now. `economics`
 * is null while it is read or when it could not be, and then only what happens now is said. It ends with the way to get the
 * past week as a notice, because whoever pays seldom opens this page.
 */
export function inShort({ economics, workItems, windowName }) {
  const measured = economics ? [mergedSentence(economics, windowName), economics.pace ? paceSentence(economics.pace) : '', economics.truncated ? `Unfold read ${count(economics.scanned)} Work Items and stopped there, so there may be more.` : ''] : [];
  return `<div class="card insights-short">${[...measured, workingSentence(workItems), waitingSentence(workItems)].filter(Boolean).map(sentence => `<p>${sentence}</p>`).join('')}<p class="meta insights-short-week">${link('#settings/notifications', 'Get this every Monday morning')}</p></div>`;
}
