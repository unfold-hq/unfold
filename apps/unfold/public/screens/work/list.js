import { escape } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { plural, dateTime } from '../../core/format.js';
import * as ui from '../../core/ui.js';
import { workItemState, verdict as verdictMeta, displayState } from '../../core/states.js';
import { listReason, routingWarning, needsYouBlocks, reasonGlyph } from '../../core/reasons.js';
import { termTitle } from '../../core/terms.js';
import { placeReason, placeWord } from '../../core/queue-line.js';
import { blockedSentence, blockerNames } from '../../core/blockers.js';
import { budgetSentence } from '../../core/budget-wait.js';
import { urgentChip } from '../../core/urgency.js';
import { administrator } from '../../core/administrators.js';
import { changeRequest } from '../../core/change-request.js';
import { retryTogetherButton } from '../../core/retry-together.js';
import { agentName } from '../../core/agents.js';
import { ploegLanes, newestFirstLane, spansStates } from './lanes.js';
import { amount, moneyText, repoName, workItemRef } from './records.js';
import { mergeStateView } from './review.js';

const laneEmpty = {
  awaiting_review: ['pull-request', 'No pull requests wait for your review', 'When the agents finish a Work Item, its pull request shows up here.', 'neutral'],
  needs_human: ['check-circle', 'Nothing needs you', 'Ploeg is handling the work. When it stops and needs a person, the Work Item shows up here first.', 'success'],
  stale: ['check-circle', 'Nothing stopped retrying', 'When Ploeg gives up on a Work Item after repeated failures, it shows up here until a person retries or closes it.', 'success'],
  leased: ['circle-half', 'Nothing is running', 'Queued Work Items start when a worker of their Team is free.', 'neutral'],
  queued: ['circle-dashed', 'The queue is empty', 'Assign a task to a Team in your tracker and Ploeg queues it here.', 'neutral'],
  open: ['inbox', 'No open Work Items', 'Assign a task to a Team in your tracker. It appears here when Ploeg picks it up.', 'neutral'],
  closed: ['check-circle', 'Nothing closed yet', 'Work Items that are done or withdrawn show up here, newest first.', 'neutral'],
};

function stateGlyph(meta) {
  return meta.live ? '<span class="live-dot" aria-hidden="true"></span>' : icon(meta.glyph);
}

function spendMini(item, context) {
  const shift = item.latestShift;
  if (context.demo || !shift || !amount(shift.budgetUsd) || shift.budgetUsd <= 0) return '';
  const running = item.state === 'leased';
  if (!running && !(amount(shift.spentUsd) && shift.spentUsd > 0)) return '';
  const text = amount(shift.spentUsd) ? `<span class="num">${moneyText(shift.spentUsd)}</span> of <span class="num">${moneyText(shift.budgetUsd)}</span>` : `Not reported of <span class="num">${moneyText(shift.budgetUsd)}</span>`;
  return `<span class="work-row-spend"><span class="work-row-spend-text">${text}</span>${ui.meter({ settled: shift.spentUsd, reserved: shift.reservedUsd, authorized: shift.budgetUsd, size: 'sm', label: '' })}</span>`;
}

function reviewChip(item, facts) {
  const fact = facts?.[item.id]?.updatedAt === item.updatedAt ? facts[item.id] : null;
  const merge = mergeStateView(item);
  const number = merge.number ?? fact?.pullRequestNumber ?? null;
  const blocked = { conflicted: 'Conflicts', draft: 'Draft' }[merge.key];
  const chip = blocked ? ui.chip({ label: `${changeRequest(item.pullRequest?.url, number).short} · ${blocked}`, tone: 'attention', icon: merge.glyph, title: `${merge.title}. ${merge.detail}` }) : '';
  return chip + verdictChip(fact, item, chip ? '' : fact?.pullRequestNumber);
}

function verdictChip(fact, item, pullRequestNumber) {
  const code = item.latestShift?.closeReason || item.closeReason || '';
  if (code === 'review_failed') {
    const pr = fact?.pullRequestNumber ? `${changeRequest(item.pullRequest?.url, fact.pullRequestNumber).short} · ` : '';
    return ui.chip({ label: `${pr}Agent review unavailable`, tone: 'attention', icon: 'pull-request', title: 'The reviewer Run kept failing, so no agent reviewed this pull request. Review it yourself.' });
  }
  const verdict = fact ? fact.verdict : code === 'review_approved' ? 'approve' : undefined;
  const verdictText = verdict === 'approve' ? 'Agent approved' : verdict === 'request_changes' ? 'Agent asked for changes' : verdict === '' ? 'No agent verdict' : verdict === null ? 'No agent review' : code === 'plan_exhausted' ? 'No changes requested' : '';
  const pr = pullRequestNumber ? changeRequest(item.pullRequest?.url, pullRequestNumber).short : '';
  const label = [pr, verdictText].filter(Boolean).join(' · ');
  if (!label) return '';
  const tone = verdict === 'approve' ? 'success' : verdict === 'request_changes' ? 'attention' : undefined;
  const title = verdict === undefined || verdict === null ? (verdictText === 'No changes requested' ? 'Every planned Round ran and no reviewer asked for more changes.' : undefined) : `${verdictMeta(verdict).label}. Agent review is evidence, not a human review.`;
  return ui.chip({ label, tone, icon: 'pull-request', title });
}

function laneHint(item, context) {
  if (item.state === 'awaiting_review' && context.lane === 'awaiting_review') return reviewChip(item, context.reviewFacts);
  if (item.state === 'queued' && item.nextEligibleAt && Date.parse(item.nextEligibleAt) > Date.now()) return ui.chip({ label: 'Retrying later', icon: 'clock', title: `Retrying after ${dateTime(item.nextEligibleAt)}` });
  if (blockerNames(item)) return ui.chip({ label: `Waits for ${blockerNames(item)}`, icon: 'clock', title: blockedSentence(item) });
  if (budgetSentence(item)) return ui.chip({ label: 'Waiting for budget', tone: 'attention', icon: 'clock', title: budgetSentence(item) });
  if (placeWord(item)) return ui.chip({ label: placeWord(item), title: placeReason(item) });
  return '';
}

function rowMeta(item, context) {
  const { allTeams, lane, grouped, demo } = context;
  const reason = listReason(item, { demo });
  const warning = routingWarning(item);
  const chips = [];
  const urgent = lane === 'closed' ? null : urgentChip(item);
  if (urgent) chips.push(ui.chip(urgent));
  if (spansStates(lane)) chips.push(`<span class="work-row-state"${reason ? ` title="${escape(`${reason.chip}: ${reason.sentence}`)}"` : ''}>${ui.stateBadge(workItemState(displayState(item)), reason ? { reason: reason.chip, reasonTone: reason.tone } : {})}</span>`);
  else if (reason && !grouped) chips.push(ui.chip({ label: reason.chip, tone: reason.tone, title: `${reason.sentence} ${reason.fix}` }));
  const hint = laneHint(item, context);
  if (hint) chips.push(hint);
  if (warning) chips.push(ui.chip({ label: warning.chip, tone: warning.tone, icon: warning.glyph, title: warning.sentence }));
  if (amount(item.infraFailures) && item.infraFailures > 0 && item.state !== 'needs_human') chips.push(ui.chip({ label: plural(item.infraFailures, 'infrastructure failure'), tone: 'severe', icon: 'zap' }));
  const facts = [`<span class="work-row-ref">${allTeams ? `${escape(item.team)} · ` : ''}${escape(workItemRef(item))}</span>`];
  if (item.harness) facts.push(`<span>${escape(agentName(item.harness))}</span>`);
  if (item.target) facts.push(`<span class="work-row-repo">${icon('branch')}${escape(repoName(item.target))}</span>`);
  if (item.latestShift) facts.push(`<span title="${escape(termTitle('round'))}">Round ${escape(item.latestShift.round)}</span>`);
  return `${chips.length ? `<span class="work-row-chips">${chips.join('')}</span>` : ''}<span class="work-row-facts dots">${facts.join('')}</span>`;
}

function rowHref(item, { lane, team }) {
  const query = new URLSearchParams(Object.entries({ lane, team }).filter(([, value]) => value));
  return `#work/${encodeURIComponent(item.id)}${query.toString() ? `?${query}` : ''}`;
}

/** One Work Item row of the list: a glyph for its reason (or state), title, reason and warning chips (unless its group names the reason), reference, repository, counters, spend of budget when there is any, and age. */
export function workRow(item, context) {
  const meta = workItemState(displayState(item));
  const reason = listReason(item, { demo: context.demo });
  return `<li>${ui.listRow({
    href: rowHref(item, context),
    data: { workRow: true, id: item.id },
    selected: context.selectedId === item.id,
    tone: reason?.tone || meta.tone,
    lead: `<span title="${escape(reason ? reason.chip : meta.label)}">${reason ? icon(reasonGlyph(reason)) : stateGlyph(meta)}</span>`,
    title: item.title || `Work Item ${item.id}`,
    meta: rowMeta(item, context),
    trail: newestFirstLane(context.lane) ? `${spendMini(item, context)}<span class="work-row-age"><span class="sr-only">Created </span>${ui.timeAgo(item.createdAt)}</span>` : `${spendMini(item, context)}<span class="work-row-age"><span class="sr-only">Updated </span>${ui.timeAgo(item.updatedAt)}</span>`,
  })}</li>`;
}

/**
 * The Needs-you list in blocks, by the one rule Now uses too (`needsYouBlocks`): flat rows with their own reason
 * chip, then one group per reason that two or more Work Items share, the largest first.
 * @returns {{ key: string, reason: object, grouped: boolean, items: object[] }[]}
 */
export function reasonGroups(items, { demo = false } = {}) {
  return needsYouBlocks(items, { demo });
}

/**
 * The band that heads a group of Work Items sharing one reason, on Now and Work: a sunken strip with the reason as an
 * overline, a small count, the one fix that clears the group and, as `action`, the markup of a button for all of them.
 * `id` labels the group.
 */
function reasonBand(reason, total, id, { fix = true, action = '' } = {}) {
  return `<div class="reason-band" data-tone="${reason.tone}" title="${escape(reason.fix)}"><span class="reason-band-icon" aria-hidden="true">${icon(reasonGlyph(reason))}</span><h3 class="reason-band-title" id="${escape(id)}">${escape(reason.chip)}<span class="reason-band-count num"><span class="sr-only">, </span>${escape(total)}<span class="sr-only"> ${total === 1 ? 'Work Item' : 'Work Items'}</span></span></h3>${fix ? `<p class="reason-band-fix" title="${escape(reason.fix)}">${escape(reason.fix)}</p>` : ''}${action}</div>`;
}

function needsMarkup(items, context) {
  const blocks = reasonGroups(items, { demo: context.demo });
  const flat = blocks.filter(block => !block.grouped).flatMap(block => block.items);
  const groups = blocks.filter(block => block.grouped);
  const rows = flat.length ? `<li class="work-flat"><ul class="list work-list-rows">${flat.map(item => workRow(item, context)).join('')}</ul></li>` : '';
  const banded = groups.map((group, index) => { const id = `work-group-${index + 1}`; return `<li class="work-group" role="group" aria-labelledby="${id}">${reasonBand(group.reason, group.items.length, id, { action: context.canRetry ? retryTogetherButton(group.reason, group.items, { id: `${id}-again`, demo: context.demo }) : '' })}<ul class="list work-list-rows">${group.items.map(item => workRow(item, { ...context, grouped: true })).join('')}</ul></li>`; }).join('');
  return `<ul class="work-groups">${rows}${banded}</ul>`;
}

function laneCount(page, errors) {
  if (!page) return null;
  return page.partial || errors ? `${page.items.length}+` : page.items.length;
}

function teamControl(model) {
  const teams = model.teams || [];
  if (teams.length >= 2) {
    const options = [`<option value=""${model.team ? '' : ' selected'}>All teams</option>`, ...teams.map(team => `<option value="${escape(team)}"${team === model.team ? ' selected' : ''}>${escape(team)}</option>`)].join('');
    return `<label class="field inline work-team"><span class="field-label">Team</span><select id="ploeg-team">${options}</select></label>`;
  }
  if (teams.length === 1) return `<span class="work-team-single"><span class="field-label">Team</span><span class="chip">${escape(teams[0])}</span></span>`;
  if (!model.data) return `<label class="field inline work-team"><span class="field-label">Team</span><select id="ploeg-team-loading" disabled><option>${escape(model.team || 'All teams')}</option></select></label>`;
  return '';
}

function laneControl(model) {
  const lanes = model.data?.available ? model.data.lanes : null;
  const errors = Boolean(model.data?.errors?.length);
  const segments = ploegLanes.map(lane => {
    const total = laneCount(lanes?.[lane.id], errors);
    return `<button type="button" class="segment" data-action="ploeg-lane" data-id="${lane.id}" aria-pressed="${!model.lanePending && model.lane === lane.id}">${escape(lane.label)}${total === null ? '' : `<span class="count">${escape(total)}</span>`}</button>`;
  }).join('');
  return `<div class="segmented work-lanes" role="group" aria-label="Lane">${segments}</div>`;
}

/** The page-header Refresh button of Work, left out while Ploeg is unavailable (the page shows its own Try again). */
export function workRefreshButton(model) {
  if (model.data && !model.data.available) return '';
  const busy = model.loading || model.refreshing;
  return `<button type="button" class="button secondary icon-only work-refresh" data-action="ploeg-refresh" data-id="toolbar" aria-label="Refresh" title="Refresh"${busy ? ' aria-disabled="true" aria-busy="true"' : ''}>${busy ? '<span class="spinner" aria-hidden="true"></span>' : icon('refresh')}</button>`;
}

export function toolbarMarkup(model) {
  if (model.data && !model.data.available) return '';
  return `<div class="toolbar work-toolbar">${teamControl(model)}${laneControl(model)}</div>`;
}

export function listMarkup(model) {
  const data = model.data;
  const lane = model.lane;
  const page = data.lanes?.[lane] || { items: [], partial: false };
  const context = { lane, team: model.team, allTeams: data.allTeams, selectedId: model.detailId, demo: data.demo, reviewFacts: model.reviewFacts, canRetry: Boolean(model.canWrite) };
  const label = ploegLanes.find(entry => entry.id === lane)?.label || 'Work';
  const heading = `<h2 class="sr-only" id="work-list-title">${escape(label)}${data.allTeams ? ', all teams' : data.selectedTeam ? `, team ${escape(data.selectedTeam)}` : ''}</h2>`;
  const note = refusedNote(lane, model.refused);
  if (!page.items.length) {
    const [glyph, title, body, tone] = data.teams.length ? laneEmpty[lane] || laneEmpty.all : ['lock', 'No Teams for your account', `Ask ${administrator()} to give your account access to a Ploeg Team.`, 'neutral'];
    return `<section class="card work-list" aria-labelledby="work-list-title">${heading}${note}${ui.emptyState({ icon: glyph, title, body: `<p>${escape(body)}</p>`, tone })}</section>`;
  }
  const more = page.partial ? `<footer class="work-list-footer"><p class="meta">${data.allTeams ? 'Showing the loaded pages of each Team.' : 'Showing the loaded pages.'} Counts cover the loaded Work Items.</p><button type="button" class="button secondary sm" data-action="ploeg-more"${model.loadingMore ? ' aria-disabled="true" aria-busy="true"' : ''}>${model.loadingMore ? '<span class="spinner" aria-hidden="true"></span>' : icon('chevron-down')}<span class="button-label">Load more</span></button></footer>` : '';
  const rows = ['needs_human', 'stale'].includes(lane)
    ? needsMarkup(page.items, context)
    : `<ul class="list work-list-rows">${page.items.map(item => workRow(item, context)).join('')}</ul>`;
  return `<section class="card flush work-list" aria-labelledby="work-list-title" aria-busy="${model.loading ? 'true' : 'false'}">${heading}${note}${rows}${more}</section>`;
}

function refusedNote(lane, refused) {
  if (lane !== 'needs_human' || !amount(refused) || refused < 1) return '';
  const one = refused === 1;
  return `<p class="work-list-note">${icon('info')}<span>Now also counts ${escape(plural(refused, 'tracker task'))} Ploeg could not start. ${one ? 'It is' : 'They are'} not a Work Item yet, so ${one ? 'it shows' : 'they show'} on <a href="#now">Now</a> only.</span></p>`;
}

export function partialNotice(data) {
  if (!data.errors?.length) return '';
  const names = data.errors.map(error => error.team).join(', ');
  const subject = data.errors.length === 1 ? `Team ${names}` : `Teams ${names}`;
  return ui.callout({ tone: 'attention', title: `Could not read ${subject}`, body: `<p>${escape(`${data.errors[0].message} The list and its counts leave out ${subject}.`)}</p>`, actions: '<button type="button" class="button secondary sm" data-action="ploeg-refresh" data-id="partial">Try again</button>' });
}

export function unavailableMarkup(model) {
  const data = model.data;
  if (!data.configured) return ui.ploegUnconfigured();
  return `<div class="card">${ui.emptyState({ icon: 'x-circle', tone: 'danger', title: 'Could not load Work', body: `<p>${escape(data.message || 'Ploeg did not answer.')}</p>`, actions: '<button type="button" class="button secondary" data-action="ploeg-refresh" data-id="unavailable">Try again</button>' })}</div>`;
}

export function listSkeleton() {
  return `<section class="card flush work-list work-list-loading" aria-busy="true" aria-label="Loading Work Items">${ui.skeleton({ rows: 6, variant: 'list' })}</section>`;
}
