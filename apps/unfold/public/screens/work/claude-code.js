import { button, callout, copyLine, figures, note, row, rows, section, stack } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { money, plural } from '../../core/format.js';
import { sessionEstimate, takeOverCommand, workCost, workItemBranch } from '../../core/linked-handoff.js';
import { harnessName, linkedHow, sessionTitle } from '../../core/linked-sessions.js';
import { runOnOwnComputer, waitsForOwnComputer } from '../../core/own-computer.js';
import { ownWorkOf } from '../../core/own-work.js';
import { outLink } from './parts.js';

const closed = new Set(['done', 'withdrawn']);
const amount = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const marked = usage => usage && amount(usage.billableUsd) && usage.markupPercent && usage.markupPercent !== '0';

function costWord(session) {
  if ((session.harness ?? 'claude-code') !== 'claude-code') return `${harnessName(session.harness)} reports no cost`;
  const estimate = sessionEstimate(session);
  if (estimate !== null) return `≈ ${money(estimate)}`;
  return session.telemetry || session.recordedUsage ? 'Sent no cost' : 'Only its owner and administrators see the cost';
}

function sessionRow(session, workItemId) {
  const how = session.workItems?.find(entry => entry.id === String(workItemId));
  const others = (session.workItems?.length ?? 0) - (how ? 1 : 0);
  return row({
    icon: 'terminal', title: sessionTitle(session), href: `#linked-session/${encodeURIComponent(session.id)}`,
    meta: [
      costWord(session), `${harnessName(session.harness ?? 'claude-code')}${session.mine ? ', you' : session.ownerName ? `, ${session.ownerName}` : ''}`,
      how ? how.how === 'mention' ? 'linked because a prompt named it' : `linked ${linkedHow(how)}` : '', others > 0 ? `also linked to ${plural(others, 'other Work Item')}` : '',
    ].filter(Boolean).map(escape),
  });
}

function billable(usage) {
  const { ploegRuns, linkedSessions } = usage ?? {};
  return [
    marked(ploegRuns) ? { label: 'Agents, billable', value: money(ploegRuns.billableUsd), means: `The cost of closed attempts plus the markup, now ${ploegRuns.markupPercent}%.${ploegRuns.openShifts ? ` ${plural(ploegRuns.openShifts, 'open attempt')} not billed yet.` : ''}` } : null,
    marked(linkedSessions) ? { label: 'Sessions, billable', value: money(linkedSessions.billableUsd), means: `${linkedSessions.scope === 'own' ? 'Your sessions’' : 'The'} recorded estimate of ${money(linkedSessions.costUsd)} plus the markup, now ${linkedSessions.markupPercent}%.` } : null,
  ].filter(Boolean);
}

/** Each linked session with its estimate, which covers the whole session and is no part of what the agents cost. */
function costPart(detail, linked) {
  if (!linked?.sessions?.length || detail.demo) return '';
  const bills = billable(linked.usage);
  const { priced } = workCost(detail, linked);
  return section({ title: 'Sessions people linked to this work', level: 3, description: priced ? 'Each amount is what the whole session would cost at API prices, with everything else it did. It is no part of the cost of this work, and a Claude plan is not billed this.' : 'Not part of the cost of this work.', body: stack([
    bills.length ? figures(bills, { label: 'What can be billed' }) : '', rows(linked.sessions.map(session => sessionRow(session, detail.item.id)), { framed: true }),
  ]) });
}

function routineOutcome(result) {
  if (result?.error) return `<p class="field-error" role="alert">${escape(result.error)}${result.code ? ` (${escape(result.code)})` : ''}</p>`;
  if (!result?.session) return '';
  return `<div role="status">${note({ html: `Your routine started session ${escape(result.session.id)}.${result.session.url ? ` ${outLink(result.session.url, 'Open it in Claude', 'claude')}` : ''}` })}</div>`;
}

/** Ploeg fires the person's own routine for the Run that waits for them (Ploeg ADR-0197 section 7). */
function startWithRoutine(detail, wait, model) {
  const result = model.routineFire?.id === detail.item.id ? model.routineFire : null;
  return section({ title: 'Start with my Claude', level: 3, body: stack([
    `<p>${escape(`Ploeg’s ${wait.role} Run (Round ${wait.round}) waits for you. Ploeg starts it by firing your own Claude routine for ${detail.item.team}, in the Team’s self-hosted environment, on your own Claude account and limits.`)}</p>`,
    routineOutcome(result),
  ]), actions: button({ label: 'Start with my Claude', icon: 'play', variant: 'primary', action: 'work-fire-routine', data: { id: detail.item.id }, busy: Boolean(model.routineBusy), disabled: Boolean(result?.session) }) });
}

function startPart(detail, model) {
  const wait = detail.item.waitingForClient;
  if (!wait || waitsForOwnComputer(detail.item)) return '';
  const yours = wait.actsFor && String(wait.actsFor) === String(model.userId);
  if (!yours) return callout({ title: 'Waits for its person’s Claude Code', body: `<p>${escape(wait.message || 'A Run of this Work Item waits for the person it acts for to start it from their own Claude Code.')}</p>` });
  const routines = model.claudeRoutines;
  if (Array.isArray(routines) && routines.includes(detail.item.team)) return startWithRoutine(detail, wait, model);
  return section({ title: 'Start in my Claude', level: 3, body: stack([
    `<p>${escape(`Ploeg’s ${wait.role} Run (Round ${wait.round}) waits for you. Run this in Claude Code, in a clone of the repository: it claims the Run through Unfold and starts it in the Team’s Claude environment on your own Claude seat.`)}</p>`,
    copyLine({ text: `/unfold:start ${detail.item.id}` }),
    Array.isArray(routines) ? note({ html: 'If this Team starts its Runs through your own Claude routine, link your Claude account once and start it here instead. <a href="#settings/accounts/claude">Link Claude</a>' }) : '',
  ]) });
}

function goOnPart(detail, model) {
  const { item } = detail;
  if (closed.has(item.state) || model.userRole === 'viewer' || detail.demo || waitsForOwnComputer(item) || runOnOwnComputer(detail)) return '';
  const own = ownWorkOf(item);
  if (own && !own.mine) return '';
  const where = item.target ? ` in a clone of ${item.target.owner}/${item.target.repo}` : '';
  const lead = own ? `Work on your own branch in your own Claude Code. Run this${where}:` : workItemBranch(detail) ? `Continue on Ploeg’s branch in your own Claude Code. Run this${where}:` : `Ploeg has no branch for it yet. Start a Claude Code session linked to it${where}:`;
  return section({ title: 'Continue in my Claude Code', level: 3, body: stack([
    `<p>${escape(lead)}</p>`, copyLine({ text: takeOverCommand(detail), multiline: true }), note({ text: 'Your session links itself to this Work Item and spends on your own Claude seat, not the Team’s budget.' }),
  ]) });
}

/** How a person goes on with a Work Item in their own Claude Code, and what the sessions people linked to it cost. */
export function claudeCodePart(detail, model = {}) {
  const parts = [costPart(detail, model.linkedSessions), startPart(detail, model), goOnPart(detail, model)].filter(Boolean);
  if (!parts.length) return '';
  const due = Boolean(detail.item.waitingForClient) && !waitsForOwnComputer(detail.item);
  return section({ id: 'work-linked-handoff', title: 'Your own Claude Code', level: 3, fold: true, note: 'Go on with this work yourself', body: stack(parts, { gap: 'lg' }), open: due || Boolean(model.openSections?.has('work-linked-handoff')) });
}
