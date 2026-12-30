import { escape } from '../../core/dom.js';
import { dateTime, plural } from '../../core/format.js';
import { workItemState, displayState } from '../../core/states.js';
import { listReason, routingWarning, needsYouBlocks, reasonGlyph } from '../../core/reasons.js';
import { placeWord } from '../../core/queue-line.js';
import { blockerNames } from '../../core/blockers.js';
import { budgetSentence } from '../../core/budget-wait.js';
import { urgentChip } from '../../core/urgency.js';
import { administrator } from '../../core/administrators.js';
import { changeRequest } from '../../core/change-request.js';
import { retryTogetherButton } from '../../core/retry-together.js';
import { agentName } from '../../core/agents.js';
import { badge, button, callout, cluster, emptyState, field, iconButton, note, page, ploegUnconfigured, row, rows, section, segmented, skeleton, stack, timeAgo } from '../../components/index.js';
import { ploegLanes, spansStates, newestFirstLane } from './lanes.js';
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

const joined = words => words.filter(Boolean).join(' · ');

function verdictWords(fact, item) {
  const code = item.latestShift?.closeReason || item.closeReason || '';
  if (code === 'review_failed') return 'no agent could review it';
  if (fact) return { approve: 'an agent approved it', request_changes: 'an agent asked for changes', '': 'no agent verdict' }[fact.verdict] ?? 'no agent review';
  return { review_approved: 'an agent approved it', plan_exhausted: 'no changes asked for' }[code] ?? '';
}

function reviewWords(item, facts) {
  const fact = facts?.[item.id]?.updatedAt === item.updatedAt ? facts[item.id] : null;
  const merge = mergeStateView(item);
  const number = merge.number ?? fact?.pullRequestNumber ?? null;
  const pull = number === null ? '' : changeRequest(item.pullRequest?.url, number).short;
  return joined([pull, { conflicted: 'conflicts with its base branch', offer: 'choose a version', draft: 'still a draft' }[merge.key], verdictWords(fact, item)]);
}

function waitWords(item) {
  if (item.state === 'queued' && item.nextEligibleAt && Date.parse(item.nextEligibleAt) > Date.now()) return `Tries again after ${dateTime(item.nextEligibleAt)}`;
  if (blockerNames(item)) return `Waits for ${blockerNames(item)}`;
  if (budgetSentence(item)) return 'Waiting for budget';
  return placeWord(item);
}

function rowWords(item, reason, { lane, grouped, reviewFacts }) {
  return joined([
    grouped ? '' : reason?.chip, item.state === 'awaiting_review' && lane === 'awaiting_review' ? reviewWords(item, reviewFacts) : waitWords(item), routingWarning(item)?.chip,
    amount(item.infraFailures) && item.infraFailures > 0 && item.state !== 'needs_human' ? plural(item.infraFailures, 'infrastructure failure') : '',
  ]);
}

function spendWords(item, demo) {
  const shift = item.latestShift;
  if (demo || !shift || !amount(shift.budgetUsd) || shift.budgetUsd <= 0) return '';
  if (amount(shift.spentUsd) && shift.spentUsd > 0) return `${moneyText(shift.spentUsd)} of ${moneyText(shift.budgetUsd)}`;
  return item.state === 'leased' ? `spend not reported, of ${moneyText(shift.budgetUsd)}` : '';
}

function rowHref(item, { lane, team }) {
  const query = new URLSearchParams(Object.entries({ lane, team }).filter(([, value]) => value));
  return `#work/${encodeURIComponent(item.id)}${query.toString() ? `?${query}` : ''}`;
}

/**
 * One Work Item of the list: what it is, why it is in this lane and what it belongs to. The mark in front has the
 * colour of its reason, or of its state.
 * @param {object} item
 * @param {{ lane: string, team?: string, allTeams?: boolean, selectedId?: string, demo?: boolean, reviewFacts?: object, grouped?: boolean }} context `grouped`: the group around it says the reason.
 * @returns {string}
 */
export function workRow(item, context) {
  const state = workItemState(displayState(item));
  const reason = listReason(item, { demo: context.demo });
  const urgent = context.lane === 'closed' ? null : urgentChip(item);
  return row({
    title: item.title || `Work Item ${item.id}`, href: rowHref(item, context), titleData: { workRow: true, id: item.id }, selected: context.selectedId === item.id,
    tone: reason?.tone || state.tone, live: !reason && state.live, icon: reason ? reasonGlyph(reason) : state.glyph,
    badge: urgent ? badge({ ...urgent, size: 'sm' }) : '', text: rowWords(item, reason, context),
    meta: [
      spansStates(context.lane) ? escape(state.label) : '',
      escape(workItemRef(item)), context.allTeams ? escape(item.team) : '', item.target ? escape(repoName(item.target)) : '', item.harness ? escape(agentName(item.harness)) : '',
      item.latestShift ? `Round ${escape(item.latestShift.round)}` : '', spendWords(item, context.demo),
    ],
    time: timeAgo(newestFirstLane(context.lane) ? item.createdAt : item.updatedAt),
  });
}

/** The Work Items that need a person: first each with a reason of its own, then one group per reason that several share, with the one fix for all of them. */
function byReason(items, context) {
  const blocks = needsYouBlocks(items, { demo: context.demo });
  const alone = blocks.filter(block => !block.grouped).flatMap(block => block.items);
  const shared = blocks.filter(block => block.grouped).map(({ reason, items: same }, index) => {
    const id = `work-group-${index + 1}`;
    return section({
      id, level: 3, title: reason.chip, count: same.length, description: reason.fix, actions: context.canRetry ? retryTogetherButton(reason, same, { id: `${id}-again`, demo: context.demo }) : '',
      body: rows(same.map(item => workRow(item, { ...context, grouped: true })), { framed: true }),
    });
  });
  return stack([alone.length ? rows(alone.map(item => workRow(item, context)), { framed: true }) : '', ...shared], { gap: 'xl' });
}

function teamControl({ teams = [], team, data }) {
  if (data && teams.length < 2) return '';
  return field({ id: 'ploeg-team', label: 'Team', inline: true, type: 'select', value: team, disabled: !data && !teams.length, options: [{ value: '', label: 'All teams' }, ...(teams.length ? teams : [team].filter(Boolean)).map(name => ({ value: name, label: name }))] });
}

function laneControl({ data, lane, lanePending }) {
  const failed = Boolean(data?.errors?.length);
  const total = page => !page ? null : page.partial || failed ? `${page.items.length}+` : page.items.length;
  return segmented({ label: 'Lane', action: 'ploeg-lane', items: ploegLanes.map(({ id, label }) => ({ id, label, count: total(data?.available ? data.lanes?.[id] : null), selected: !lanePending && lane === id })) });
}

/** The page-header Refresh button of Work, left out while Ploeg is unavailable (the page shows its own Try again). */
export function workRefreshButton({ data }) {
  return data && !data.available ? '' : iconButton({ icon: 'refresh', label: 'Refresh', action: 'ploeg-refresh', data: { id: 'toolbar' } });
}

function refusedNote(lane, refused) {
  if (lane !== 'needs_human' || !amount(refused) || refused < 1) return '';
  const one = refused === 1;
  return note({ html: `Now also counts ${escape(plural(refused, 'tracker task'))} Ploeg could not start. ${one ? 'It is' : 'They are'} not a Work Item yet, so ${one ? 'it shows' : 'they show'} on <a href="#now">Now</a> only.`, icon: 'info' });
}

function laneList(model) {
  const { data, lane } = model;
  const loaded = data.lanes?.[lane] || { items: [], partial: false };
  const context = { lane, team: model.team, allTeams: data.allTeams, selectedId: model.detailId, demo: data.demo, reviewFacts: model.reviewFacts, canRetry: Boolean(model.canWrite) };
  if (!loaded.items.length) {
    const [glyph, title, words, tone] = data.teams.length ? laneEmpty[lane] || laneEmpty.open : ['lock', 'No Teams for your account', `Ask ${administrator()} to give your account access to a Ploeg Team.`, 'neutral'];
    return emptyState({ icon: glyph, title, body: `<p>${escape(words)}</p>`, tone });
  }
  return stack([
    ['needs_human', 'stale'].includes(lane) ? byReason(loaded.items, context) : rows(loaded.items.map(item => workRow(item, context)), { framed: true }),
    loaded.partial ? cluster([button({ label: model.loadingMore ? 'Loading…' : 'Load more', size: 'sm', action: 'ploeg-more', busy: model.loadingMore }), `<span class="meta">The counts cover the Work Items loaded so far.</span>`]) : '',
  ], { gap: 'md' });
}

function partialNotice({ errors = [] }) {
  if (!errors.length) return '';
  const names = errors.map(error => error.team).join(', ');
  const subject = errors.length === 1 ? `Team ${names}` : `Teams ${names}`;
  return callout({ tone: 'attention', title: `Could not read ${subject}`, body: `<p>${escape(`${errors[0].message} The list and its counts leave out ${subject}.`)}</p>`, actions: button({ label: 'Try again', size: 'sm', action: 'ploeg-refresh', data: { id: 'partial' } }) });
}

/**
 * The Work list: which Team, which lane and the Work Items in it.
 * @param {object} model What `workMarkup` takes.
 * @returns {string}
 */
export function workList(model) {
  const { data, lane } = model;
  if (data && !data.available) return data.configured
    ? emptyState({ icon: 'x-circle', tone: 'danger', title: 'Could not load Work', body: `<p>${escape(data.message || 'Ploeg did not answer.')}</p>`, actions: button({ label: 'Try again', action: 'ploeg-refresh', data: { id: 'unavailable' } }) })
    : ploegUnconfigured();
  const loading = !data || model.lanePending;
  const name = ploegLanes.find(({ id }) => id === lane)?.label || 'Work';
  const scope = data?.allTeams ? ', all teams' : data?.selectedTeam ? `, team ${data.selectedTeam}` : '';
  return page([
    stack([cluster([teamControl(model), laneControl(model)]), ...(loading ? [] : [partialNotice(data), refusedNote(lane, model.refused)])], { gap: 'md' }),
    `<section id="work-list" aria-label="${escape(`${name}${scope}`)}" aria-busy="${loading || model.loading ? 'true' : 'false'}">${loading ? skeleton({ rows: 6, variant: 'list' }) : laneList(model)}</section>`,
  ]);
}
