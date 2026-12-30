import { escape } from '../../core/dom.js';
import { count, listed, plural, timeHtml } from '../../core/format.js';
import { callout, figures, note, row, rows, section, stack } from '../../core/ui.js';

function untold(summary, windowName) {
  if (!summary.untold) return '';
  const period = Date.parse(summary.untoldSince) > Date.parse(summary.since) ? '14 days' : windowName;
  const [agents, went] = summary.untold === 1 ? ['1 agent', 'It'] : [`${count(summary.untold)} agents`, 'They'];
  return callout({
    tone: 'attention', icon: 'bell', title: `Nobody was told about ${agents} in the last ${period}`,
    body: `<p>${went} went off course while nobody who can see the work had asked for a notice, so only somebody who happened to look could step in. Everybody chooses it for themselves: <strong>A running agent goes off course</strong> under <a href="#settings/notifications">Notifications</a>.</p>`,
  });
}

const judged = ({ right, fine, unanswered }) => listed([right ? `${count(right)} right` : '', fine ? `${count(fine)} fine` : '', unanswered ? `${count(unanswered)} not answered` : ''].filter(Boolean));

const problemRow = (entry, now) => row({
  id: `insights-problem-${entry.problem}`, title: entry.title, text: entry.prevent, time: escape(plural(entry.alerts, 'time')),
  meta: [`<span>Latest: <a href="#work/${escape(entry.latest.workItemId)}">${escape(entry.latest.title)}</a>, ${timeHtml(entry.latest.at, { now })}</span>`, escape(judged({ right: entry.right, fine: entry.fine }) || 'Nobody answered')],
});

/** What went wrong with running agents in the window and what a Team can change about it: '' while nobody was called and nobody corrected an agent. */
export function wentWrong(summary, windowName, now) {
  if (!summary?.alerts && !summary?.unnoticed) return '';
  const called = [
    summary.alerts ? `${plural(summary.alerts, 'alert')} on ${plural(summary.runs, 'Run')}: ${judged(summary)}.` : 'No alerts.',
    summary.unnoticed ? `People corrected ${plural(summary.unnoticed, 'agent')} without an alert.` : '',
    summary.truncated ? 'The window holds more work than one reading covers, so there may be more.' : '',
  ].filter(Boolean).join(' ');
  return section({
    id: 'insights-problems', title: 'Where agents went wrong', description: 'And what makes it happen less.',
    body: stack([untold(summary, windowName), summary.problems.length ? rows(summary.problems.map(entry => problemRow(entry, now)), { framed: true, label: 'Where agents went wrong' }) : '', note({ text: called })]),
  });
}

/** How often pull requests got in each other's way in the window: '' while none was merged on trial and none came to conflict in review. */
export function sameFiles(fits, windowName) {
  if (!fits?.tried && !fits?.conflictedInReview) return '';
  const asked = fits.fitsAfterTurn + fits.conflictsAfterTurn;
  return section({
    id: 'insights-fits', title: 'Work in the same files', description: 'Pull requests that were open at the same time.',
    body: figures([
      ...(fits.tried ? [
        { label: 'Shared a file', value: count(fits.fits + asked + fits.conflicts), means: `Of ${plural(fits.tried, 'time')} an agent delivered.` },
        { label: 'Solved by the agent', value: count(fits.fitsAfterTurn), means: asked ? `Of ${plural(asked, 'time')} it was asked to.` : 'No agent was asked to.' },
        { label: 'Go in one by one', value: count(fits.conflicts + fits.conflictsAfterTurn), means: 'The review says which one goes first.' },
      ] : []),
      { label: 'Conflicted in review', value: count(fits.conflictedInReview), means: 'Something else went in first.' },
    ], { label: `Work in the same files, last ${windowName}` }),
  });
}
