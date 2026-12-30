import { escape } from './dom.js';
import { button, callout, card, foldCard, stat } from './ui.js';
import { compactCount, money, plural } from './format.js';
import { icon } from './icons.js';
import { runOnOwnComputer, waitsForOwnComputer } from './own-computer-rules.js';
import { harnessName, linkedHow, sessionTitle } from './linked-sessions.js';
import { briefFacts } from '../start.js';
import { shellQuote } from './checkout.js';
import { ownWorkOf } from './own-work.js';
import { informationOnly, latestReportLine, openQuestionsLine, plainText } from './work-brief.js';

export { shellQuote };

const closedStates = new Set(['done', 'withdrawn']);
const amount = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** The branch Ploeg's work on a Work Item lives on: its latest attempt's branch, or '' when no attempt opened one. */
export function workItemBranch(detail) {
  const shifts = [detail.item?.latestShift, ...(detail.shifts ?? [])].filter(Boolean);
  return shifts.find(shift => shift.branch)?.branch ?? '';
}

/**
 * The first prompt for a person who takes a Work Item over in their own Claude Code: its title, what the latest Run
 * reported, and the questions that still wait for a person. Tracker and agent text, so it is marked as such.
 */
export function takeOverBrief(detail) {
  const own = ownWorkOf(detail.item);
  if (own) return [
    `I do Unfold Work Item ${detail.item.id} myself: ${plainText(detail.item.title, 200)}.`,
    latestReportLine(detail),
    openQuestionsLine(detail),
    `${informationOnly} ${own.pullRequest ? 'Read the branch and the pull request, then tell me what is left.' : 'Read the task and the code it touches, then tell me how you would do it before you change anything.'}`,
  ].filter(Boolean).join('\n');
  return [
    `I am taking over Unfold Work Item ${detail.item.id} from Ploeg: ${plainText(detail.item.title, 200)}.`,
    latestReportLine(detail) || 'No Run has reported yet.',
    openQuestionsLine(detail),
    `${informationOnly} Read the branch and the pull request, then tell me where it stands and what you would do next.`,
  ].filter(Boolean).join('\n');
}

/**
 * The command that continues a Work Item in the person's own Claude Code: fetch and switch to its branch, then start
 * Claude Code with `UNFOLD_WORK_ITEM` set so the plugin links the session, and the brief as the first prompt. Without a
 * branch it only starts the linked session. Work a person does themselves continues on their branch, which is made
 * from the base branch while it is not on the forge yet.
 */
export function takeOverCommand(detail) {
  const own = ownWorkOf(detail.item);
  const base = detail.item.target?.baseBranch;
  if (own && !own.pullRequest && base) return `git fetch origin ${shellQuote(base)} && { git switch ${shellQuote(own.branch)} 2>/dev/null || git switch --no-track -c ${shellQuote(own.branch)} ${shellQuote(`origin/${base}`)}; } && ${linkedStart(detail)}`;
  const branch = own?.branch ?? workItemBranch(detail);
  return branch ? `git fetch origin ${shellQuote(branch)} && git switch ${shellQuote(branch)} && ${linkedStart(detail)}` : linkedStart(detail);
}

const linkedStart = detail => `UNFOLD_WORK_ITEM=${shellQuote(detail.item.id)} claude ${shellQuote(takeOverBrief(detail))}`;

/** A linked session's API-price estimate: the higher of what the metrics store says now and what Unfold recorded, or null when neither is known. */
export function sessionEstimate(session) {
  const values = [session.telemetry?.costUsd, session.recordedUsage?.costUsd].filter(amount);
  return values.length ? Math.max(...values) : null;
}

/**
 * A Work Item's cost by source, never added together: what Ploeg metered over every attempt, and the API-price estimates
 * of the linked sessions whose telemetry the viewer may see, live or as Unfold recorded it. `untracked` counts linked sessions of harnesses that send no cost (only Claude Code
 * does), `hidden` Claude Code sessions whose cost only their owner or an administrator sees, and `unknown` those whose
 * telemetry had no cost.
 */
export function workCost(detail, linked) {
  const shifts = (detail.shifts?.length ? detail.shifts : [detail.item?.latestShift]).filter(Boolean);
  const spent = shifts.map(shift => shift.spentUsd).filter(amount);
  const ploegUsd = spent.length ? spent.reduce((sum, value) => sum + value, 0) : null;
  const all = linked?.sessions ?? [];
  const sessions = all.filter(session => (session.harness ?? 'claude-code') === 'claude-code');
  const seen = sessions.filter(session => session.telemetry || session.recordedUsage);
  const priced = seen.filter(session => sessionEstimate(session) !== null);
  const sessionsUsd = priced.length ? priced.reduce((sum, session) => sum + sessionEstimate(session), 0) : null;
  return { ploegUsd, sessionsUsd, sessions: all.length, priced: priced.length, untracked: all.length - sessions.length, hidden: sessions.length - seen.length, unknown: seen.length - priced.length };
}

/** What one linked session's row says for its cost: its estimate, or why there is none to show. */
function sessionCost(session) {
  if ((session.harness ?? 'claude-code') !== 'claude-code') return `<span class="meta">${escape(harnessName(session.harness))} reports no cost</span>`;
  const estimate = sessionEstimate(session);
  if (estimate !== null) return `<span class="linked-cost-amount">≈ ${escape(money(estimate))}</span>`;
  return `<span class="meta">${session.telemetry || session.recordedUsage ? 'Sent no cost' : 'Only its owner and administrators see the cost'}</span>`;
}

function sessionCostRow(session, workItemId) {
  const how = session.workItems?.find(entry => entry.id === String(workItemId));
  const others = (session.workItems?.length ?? 0) - (how ? 1 : 0);
  const facts = [
    `${harnessName(session.harness ?? 'claude-code')}${session.mine ? ' · you' : session.ownerName ? ` · ${session.ownerName}` : ''}`,
    how ? how.how === 'mention' ? 'linked because a prompt named it' : `linked ${linkedHow(how)}` : '',
    others > 0 ? `also linked to ${plural(others, 'other Work Item')}` : '',
  ].filter(Boolean).join(' · ');
  return `<li class="linked-session-row"><div class="linked-session-text"><a class="work-inline-link" href="#linked-session/${escape(encodeURIComponent(session.id))}">${escape(sessionTitle(session))}${icon('arrow')}</a><p class="meta">${escape(facts)}</p></div>${sessionCost(session)}</li>`;
}

/** What the agents of a Work Item cost, and apart from it each linked session with its estimate, which covers the whole session and is no part of that cost. */
function costMarkup(detail, linked) {
  if (!linked?.sessions?.length || detail.demo) return '';
  const cost = workCost(detail, linked);
  const attempts = detail.shifts?.length || (detail.item?.latestShift ? 1 : 0);
  const tiles = [
    stat({ label: 'Cost of this work', value: money(cost.ploegUsd), detail: `What the models of Ploeg’s agents cost, over ${plural(attempts, 'attempt')}.`, icon: 'layers' }),
    ploegBillableStat(linked.usage?.ploegRuns),
    linkedBillableStat(linked.usage?.linkedSessions),
  ].join('');
  const what = cost.priced ? '<p class="meta">Not part of the cost above. Each amount is what the whole session would cost at API prices, with everything else it did. A Claude plan is not billed this.</p>' : '<p class="meta">Not part of the cost above.</p>';
  return `<div class="stat-row linked-cost-stats">${tiles}</div><div class="linked-cost-sessions"><h3 class="field-label">Sessions people linked to this work</h3>${what}<ul class="linked-session-list">${linked.sessions.map(session => sessionCostRow(session, detail.item.id)).join('')}</ul></div>`;
}

const marked = usage => usage && amount(usage.billableUsd) && usage.markupPercent && usage.markupPercent !== '0';

/** What Ploeg's closed Shifts bill with the owner's markup on Ploeg Runs; shown only when there is one. */
function ploegBillableStat(usage) {
  if (!marked(usage)) return '';
  const open = usage.openShifts ? ` ${plural(usage.openShifts, 'open attempt')} not billed yet.` : '';
  return stat({ label: 'Ploeg, billable', value: money(usage.billableUsd), detail: `Closed attempts’ metered cost plus the markup, now ${usage.markupPercent}%.${open}`, icon: 'coins' });
}

/** What the linked sessions' recorded estimate bills with the owner's markup on linked sessions; shown only when there is one. */
function linkedBillableStat(usage) {
  if (!marked(usage)) return '';
  const whose = usage.scope === 'own' ? 'Your sessions’' : 'The';
  return stat({ label: 'Linked sessions, billable', value: money(usage.billableUsd), detail: `${whose} recorded estimate of ${money(usage.costUsd)} plus the markup, now ${usage.markupPercent}%.`, icon: 'coins' });
}

function startInClaudeMarkup(detail, model) {
  const wait = detail.item.waitingForClient;
  if (!wait || waitsForOwnComputer(detail.item)) return '';
  const command = `/unfold:start ${detail.item.id}`;
  const yours = wait.actsFor && String(wait.actsFor) === String(model.userId);
  if (!yours) return callout({ tone: 'neutral', icon: 'info', title: 'Waits for its person’s Claude Code', body: `<p>${escape(wait.message || 'A Run of this Work Item waits for the person it acts for to start it from their own Claude Code.')}</p>` });
  const routines = model.claudeRoutines;
  if (Array.isArray(routines) && routines.includes(detail.item.team)) return startWithRoutineMarkup(detail, wait, model);
  const hint = Array.isArray(routines) ? `<p class="meta">${escape('If this Team starts its Runs through your own Claude routine, link your Claude account once and start it here instead.')} <a href="#settings/accounts/claude">Link Claude</a></p>` : '';
  return `${startWithCommandMarkup(wait, command)}${hint}`;
}

function startWithCommandMarkup(wait, command) {
  return `<div class="linked-start-claude"><p class="field-label">Start in my Claude</p><p>${escape(`Ploeg's ${wait.role} Run (round ${wait.round}) waits for you. Run this in Claude Code, in a clone of the repository: it claims the Run through Unfold and starts it in the Team's Claude environment on your own Claude seat.`)}</p><p><code class="mono">${escape(command)}</code> ${button({ label: 'Copy', icon: 'copy', size: 'sm', action: 'linked-session-copy', data: { text: command } })}</p></div>`;
}

/** Start with my Claude: Ploeg fires the person's own routine for the Run that waits for them (Ploeg ADR-0197 section 7). */
function startWithRoutineMarkup(detail, wait, model) {
  const result = model.routineFire?.id === detail.item.id ? model.routineFire : null;
  const outcome = result?.error
    ? `<p class="meta" role="alert">${escape(result.error)}${result.code ? ` (${escape(result.code)})` : ''}</p>`
    : result?.session
      ? `<p class="meta" role="status">${escape(`Your routine started session ${result.session.id} for the ${wait.role} Run.`)}${result.session.url ? ` <a href="${escape(result.session.url)}" target="_blank" rel="noopener noreferrer">Open it in Claude</a>` : ''}</p>`
      : '';
  const start = button({ label: 'Start with my Claude', icon: 'play', variant: 'primary', size: 'sm', action: 'work-fire-routine', data: { id: detail.item.id }, busy: Boolean(model.routineBusy), disabled: Boolean(result?.session) });
  return `<div class="linked-start-claude"><p class="field-label">Start with my Claude</p><p>${escape(`Ploeg's ${wait.role} Run (round ${wait.round}) waits for you. Ploeg starts it by firing your own Claude routine for ${detail.item.team}, in the Team's self-hosted environment, on your own Claude account and limits.`)}</p><p>${start}</p>${outcome}</div>`;
}

function takeOverMarkup(detail, model) {
  if (closedStates.has(detail.item.state) || model.userRole === 'viewer' || detail.demo || waitsForOwnComputer(detail.item) || runOnOwnComputer(detail)) return '';
  const own = ownWorkOf(detail.item);
  if (own && !own.mine) return '';
  const branch = workItemBranch(detail);
  const command = takeOverCommand(detail);
  const where = detail.item.target ? ` in a clone of ${detail.item.target.owner}/${detail.item.target.repo}` : '';
  const lead = own ? `Work on your own branch in your own Claude Code. Run this${where}:` : branch ? `Continue on Ploeg's branch in your own Claude Code. Run this${where}:` : `Ploeg has no branch for it yet. Start a Claude Code session linked to it${where}:`;
  return `<div class="linked-take-over"><p class="field-label">Continue in my Claude Code</p><p>${escape(lead)}</p><pre class="linked-take-over-command mono" data-private><code>${escape(command)}</code></pre><p>${button({ label: 'Copy command', icon: 'copy', size: 'sm', action: 'linked-session-copy', data: { text: command } })} <span class="meta">${escape('Your session links itself to this Work Item and spends on your own Claude seat, not the Team’s budget.')}</span></p></div>`;
}

/**
 * The Work Item page's "Your Claude Code" card: what the work cost and the linked sessions beside it, Start in my
 * Claude, and Continue in my Claude Code. With a cost it is called "Cost and Claude Code". With `openSections` it folds to one line, unless a linked session costs something or a Run waits
 * for the person. With `foldedHandoff` it always folds, because the page already says what the sessions cost.
 */
export function linkedWorkMarkup(detail, model = {}) {
  const cost = costMarkup(detail, model.linkedSessions);
  const news = [cost, startInClaudeMarkup(detail, model)].filter(Boolean).join('');
  const takeOver = takeOverMarkup(detail, model);
  const body = news || takeOver ? `<div class="linked-handoff">${news}${takeOver}</div>` : '';
  if (body && model.foldedHandoff) return foldCard({ id: 'work-linked-handoff', title: 'Your own Claude Code', icon: 'terminal', note: 'Go on with this work yourself', body, open: Boolean(detail.item.waitingForClient) && !waitsForOwnComputer(detail.item) });
  if (body && !news && model.openSections) return foldCard({ id: 'work-linked-handoff', title: 'Your Claude Code', icon: 'terminal', note: 'Continue this work yourself', body, open: model.openSections.has('work-linked-handoff') });
  return body ? card({ id: 'work-linked-handoff', title: cost ? 'Cost and Claude Code' : 'Your Claude Code', subtitle: cost ? '' : 'Continue this work yourself', icon: 'terminal', body, region: true }) : '';
}

/** The stat row of a person's own sessions over a window, from `GET /api/linked-sessions/digest`. */
export function digestMarkup(digest) {
  if (!digest) return '';
  const days = digest.window === '30d' ? '30 days' : '7 days';
  const tiles = [
    stat({ label: 'Sessions', value: compactCount(digest.active), detail: `${compactCount(digest.started)} started in the last ${days}`, icon: 'bot' }),
    stat({ label: 'Work Items', value: compactCount(digest.workItems), detail: 'Linked to those sessions', icon: 'work' }),
    stat({ label: 'Commits', value: compactCount(digest.commits), detail: `${compactCount(digest.aiLines)} AI-written ${digest.aiLines === 1 ? 'line' : 'lines'}`, icon: 'check' }),
    stat({ label: 'API-price estimate', value: digest.costUsd === null ? 'Not reported' : money(digest.costUsd), detail: digest.costReason || (digest.uncosted ? `Claude Code sessions only: ${plural(digest.uncosted, 'other session')} reported no cost. A Claude plan is not billed this.` : 'Claude Code’s own estimate. A Claude plan is not billed this.'), icon: 'coins', quiet: digest.costUsd === null }),
  ].join('');
  return `<div class="stat-row linked-digest-stats">${tiles}</div>${digest.truncated ? '<p class="meta">Only your most recent sessions are counted.</p>' : ''}`;
}

/** The live check under a brief: its length and whether it names acceptance conditions, as the Start lane judges a task. `action` is what Add a Done when list runs. */
export function briefCheck(brief, { action } = { action: 'linked-start-done-when' }) {
  const glyph = fact => fact.ok === true ? icon('check') : fact.ok === false ? icon('x-circle') : icon('help-circle');
  const facts = briefFacts(brief);
  const doneWhen = facts.some(fact => fact.ok === null) ? ` ${button({ label: 'Add a Done when list', icon: 'plus', variant: 'ghost', size: 'xs', action })}` : '';
  return `<ul class="sheet-facts">${facts.map(fact => `<li data-ok="${fact.ok === null ? 'unknown' : fact.ok}"><span class="sheet-fact-mark" aria-hidden="true">${glyph(fact)}</span><span>${escape(fact.text)}</span></li>`).join('')}</ul>${doneWhen}`;
}

/** The owner's form that starts a Work Item from this session: title, brief with its live check, then Team and a ready repository, preselected from the session's own. */
export function startWorkItemForm(session, options, draft = {}) {
  if (!session.mine) return '';
  if (!options) return '<p class="meta">Reading your Teams and repositories…</p>';
  if (options.error) return callout({ tone: 'neutral', icon: 'info', title: 'Cannot start a Work Item here', body: `<p>${escape(options.error)}</p>` });
  if (!options.teams.length || !options.targets.length) return `<p class="meta">${escape(options.message || 'You have no Team to start a Work Item for.')}</p>`;
  const teams = options.teams.map(team => `<option value="${escape(team)}"${team === draft.team ? ' selected' : ''}>${escape(team)}</option>`).join('');
  const chosen = options.targets.some(target => target.key === draft.target) ? draft.target : options.suggested;
  const targets = options.targets.map(target => `<option value="${escape(target.key)}"${target.key === chosen ? ' selected' : ''}>${escape(`${target.repository}${target.baseBranch ? ` @ ${target.baseBranch}` : ''}`)}</option>`).join('');
  const title = escape(String(draft.title ?? session.title ?? '').slice(0, 200));
  const brief = String(draft.brief ?? '');
  return `<form class="linked-start-form" data-form="linked-session-start" data-id="${escape(session.id)}">
    <div class="field"><label class="field-label" for="linked-start-title">Title</label><input id="linked-start-title" class="linked-start-title" name="title" maxlength="200" required value="${title}" placeholder="Show customers when their order arrives"></div>
    <div class="field"><label class="field-label" for="linked-start-brief">Brief</label><textarea id="linked-start-brief" name="brief" rows="6" maxlength="20000" required aria-describedby="linked-start-brief-hint linked-start-brief-check" placeholder="What should change, and what must be true when it is done?">${escape(brief)}</textarea><p class="field-hint" id="linked-start-brief-hint">Ploeg’s Runs start from this brief alone, not from this session’s conversation.</p><div class="linked-start-check" id="linked-start-brief-check" data-brief-check aria-live="polite">${briefCheck(brief)}</div></div>
    <div class="linked-start-where">
      <div class="field"><label class="field-label" for="linked-start-team">Team</label><select id="linked-start-team" name="team" required>${teams}</select></div>
      <div class="field"><label class="field-label" for="linked-start-target">Repository</label><select id="linked-start-target" name="target" required>${targets}</select></div>
    </div>
    <div class="linked-start-submit">${button({ label: 'Start the Work Item', icon: 'send', type: 'submit', variant: 'primary' })}<p class="meta">Ploeg queues it and runs it with the Team’s budget. Starting it spends nothing; this session is linked to the new Work Item.</p></div>
  </form>`;
}

/** Each linked Work Item with "Let Ploeg finish this", or the reason it cannot be handed over now, under `label`. */
export function handOffMarkup(session, readiness, { label = 'Hand it to Ploeg' } = {}) {
  if (!session.mine || !session.workItems?.length) return '';
  if (!readiness) return '<p class="meta">Checking whether Ploeg can take it over…</p>';
  const rows = readiness.workItems.map(entry => `<li><span>${escape(entry.title ? `${entry.id} · ${entry.title}` : `Work Item ${entry.id}`)}</span> ${button({ label: 'Let Ploeg finish this', icon: 'send', size: 'sm', action: 'linked-session-hand-off', data: { id: session.id, workItem: entry.id }, disabled: !entry.available, title: entry.available ? 'Ploeg restarts it with a note on your branch, last commit and pull request.' : entry.reason })}${entry.available ? '' : ` <span class="meta">${escape(entry.reason)}</span>`}</li>`).join('');
  return `<div class="linked-hand-off"><p class="field-label">${escape(label)}</p><p class="meta">Ploeg starts a new attempt from the Team’s budget. Its Runs read where your session left off: your branch, last commit and pull request.</p><ul class="linked-session-work">${rows}</ul></div>`;
}
