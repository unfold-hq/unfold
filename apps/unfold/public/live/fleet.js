import { workItemRef } from '../ploeg.js';
import { refusalSentence } from '../now.js';
import { demoNote } from '../core/ui.js';
import { safeUrl } from '../core/dom.js';
import { listReason } from '../core/reasons.js';
import { runFailure, outcomeOf, runOutcome } from '../core/states.js';
import { compactDuration, dateTime, money, plural, time } from '../core/format.js';
import { cx, escape, plane, span } from './parts.js';
import { harnessName } from '../core/linked-sessions.js';
import { linkedWaitReason } from '../core/linked-waiting.js';
import { permissionButtons, permissionsBySession } from '../core/linked-permissions.js';

/** The places a Work Item can be on the fleet board, in flight order. */
export const fleetStages = Object.freeze([
  { id: 'gate', label: 'At the gate', hint: 'Queued for a worker of its Team, or proposed and waiting for a yes' },
  { id: 'air', label: 'In the air', hint: 'An agent is working on it' },
  { id: 'holding', label: 'Holding', hint: 'Ploeg stopped and will not retry by itself' },
  { id: 'approach', label: 'On approach', hint: 'A pull request waits for your review' },
  { id: 'landed', label: 'Landed · 24 h', hint: 'Runs that finished in the last 24 hours' },
]);

/** How many Work Items one stage of a lane draws before it links to the rest. */
export const stageLimit = 4;

/** How many of a Team's most recent Runs its contrail draws. */
export const trailLimit = 10;

/** How many rows each flight board lists. */
export const boardLimit = 8;

const day = 86_400_000;
const moment = value => { const at = typeof value === 'number' ? value : Date.parse(value ?? ''); return Number.isFinite(at) ? at : null; };
const list = value => Array.isArray(value) ? value : [];
const runRef = run => String(run.externalRef || `#${run.workItemId}`);
const longest = seconds => { const known = seconds.filter(value => value !== null); return known.length ? Math.max(...known) : null; };
const amount = value => typeof value === 'number' && Number.isFinite(value) ? value : 0;

function planeOf(item, run, at) {
  const started = moment(run?.startedAt);
  const waiting = item.state === 'proposed' ? moment(item.createdAt) : moment(item.updatedAt) ?? moment(item.createdAt);
  return {
    id: String(item.id),
    ref: workItemRef(item),
    title: String(item.title ?? ''),
    href: `#work/${encodeURIComponent(item.id)}`,
    state: item.state,
    role: run?.role ?? '',
    round: run?.round ?? item.latestShift?.round ?? null,
    reads: run ? run.writes === false : false,
    seconds: started === null ? null : Math.max(0, Math.round((at - started) / 1000)),
    waited: waiting === null ? null : Math.max(0, Math.round((at - waiting) / 1000)),
    reason: listReason(item),
    pullRequestUrl: item.pullRequestUrl || '',
    proposed: item.state === 'proposed',
  };
}

/** Where the person's own live sessions sit in their lane: idle under the gate, working in the air, waiting under holding. */
export const yourStages = Object.freeze({ idle: 'gate', working: 'air', waiting: 'holding' });

const yourLabels = { gate: 'Idle', air: 'Working', holding: 'Waits for you', approach: '', landed: '' };

function yourPlane(session, at, asked = []) {
  const seen = moment(session.lastSeenAt);
  const started = moment(session.startedAt);
  return {
    id: String(session.id),
    ref: `Your ${harnessName(session.harness)} session`,
    title: String(session.displayTitle || session.title || (session.branch ? `On ${session.branch}` : `${harnessName(session.harness)} session`)),
    href: `#linked-session/${encodeURIComponent(session.id)}`,
    state: session.state,
    branch: String(session.branch ?? ''),
    waited: seen === null ? null : Math.max(0, Math.round((at - seen) / 1000)),
    seconds: started === null ? null : Math.max(0, Math.round((at - started) / 1000)),
    reason: session.state === 'waiting' ? linkedWaitReason(session, asked) : null,
    permission: session.state === 'waiting' ? asked[0] ?? null : null,
  };
}

function yourLane(linked, at, permissions) {
  const asked = permissionsBySession(permissions);
  const live = list(linked).filter(session => session?.mine && yourStages[session.state]);
  if (!live.length) return null;
  const lane = { team: 'You', yours: true, gate: [], air: [], holding: [], approach: [], refused: [], landed: null, trail: [], spend: null, lastActivityAt: null, parked: false };
  for (const session of live) lane[yourStages[session.state]].push(yourPlane(session, at, asked.get(String(session.id)) ?? []));
  for (const stage of ['gate', 'air', 'holding']) lane[stage].sort((a, b) => (b.waited ?? -1) - (a.waited ?? -1));
  lane.tone = lane.holding.length ? 'attention' : lane.air.length ? 'live' : 'neutral';
  return lane;
}

function trailTone(run) {
  if (run.outcome === 'failed') return runFailure(run)?.infra ? 'machine' : 'failed';
  return runOutcome(run.outcome)?.tone ?? 'neutral';
}

const stuckFix = 'Read why it stuck, then clarify or split the ticket';

function remark(run) {
  if (run.state === 'running') return { text: 'Running', tone: 'live', fix: '' };
  if (run.outcome === 'failed') { const failure = runFailure(run); return { text: failure?.infra ? 'Infrastructure fault' : (failure?.label ?? 'Failed'), tone: failure?.infra ? 'machine' : 'failed', fix: failure && !failure.infra ? failure.next ?? '' : '' }; }
  const outcome = outcomeOf(run);
  return { text: outcome?.short ?? outcome?.label ?? 'Finished', tone: outcome?.tone ?? 'neutral', fix: run.outcome === 'stuck' ? stuckFix : '' };
}

function refusalOf(entry, at) {
  const href = entry.link === 'none' ? '' : safeUrl(entry.url);
  const refusedAt = moment(entry.refusedAt);
  return { key: `${entry.provider}-${entry.externalId}`, ref: workItemRef(entry), title: String(entry.title || `Task ${entry.externalId}`), team: entry.team, why: refusalSentence(entry), href: href || '', waited: refusedAt === null ? null : Math.max(0, Math.round((at - refusedAt) / 1000)) };
}

function laneTone(lane) {
  if (lane.holding.length || lane.refused.length) return 'attention';
  if (lane.approach.length) return 'review';
  if (lane.air.length) return 'live';
  if (lane.gate.length) return 'neutral';
  return 'quiet';
}

/**
 * The whole fleet as one view model: every Team the person can read as a lane, its Work Items placed from the gate
 * to landed, its last Runs as a contrail, its spend, and the departures and arrivals boards. Built only from a
 * `GET /api/ploeg/now` and a 24-hour `GET /api/ploeg/summary` response; nothing is estimated. A Team that has nothing
 * placed and flew no Run in 24 hours is parked. `missing` names what Ploeg could not list, so a short count says so.
 * `linked`, the person's own Linked Sessions (`GET /api/linked-sessions`), becomes `yours`: a lane of their live
 * sessions, idle, working or waiting for them, kept apart from the Teams' lanes and totals. Ended and stale sessions
 * are left out; null when none is live. `permissions` (`GET /api/linked-permissions`) gives a waiting session the tool
 * prompt it asked Unfold to answer, which its chip offers to approve or deny.
 * @param {{ now: object|null, summary?: object|null, linked?: object[]|null, permissions?: object[]|null, at?: number }} input
 * @returns {object}
 */
export function fleetModel({ now, summary = null, linked = null, permissions = null, at = Date.now() } = {}) {
  const waiting = list(now?.waiting);
  const active = list(now?.active);
  const running = list(now?.running);
  const recent = list(now?.recent);
  const refused = list(now?.refused);
  const teamSummaries = new Map(list(summary?.teams).map(entry => [entry.team, entry]));
  const runFor = new Map();
  for (const run of running) if (!runFor.has(String(run.workItemId))) runFor.set(String(run.workItemId), run);
  const names = [...new Set([...list(now?.teams), ...teamSummaries.keys(), ...waiting.map(item => item.team), ...active.map(item => item.team), ...running.map(run => run.team), ...recent.map(run => run.team)].filter(Boolean))];

  const lanes = names.map(team => {
    const own = items => items.filter(item => item.team === team);
    const facts = teamSummaries.get(team) ?? null;
    const runs = recent.filter(run => run.team === team);
    const lane = {
      team,
      gate: [...own(active).filter(item => item.state === 'queued'), ...own(waiting).filter(item => item.state === 'proposed')].map(item => planeOf(item, null, at)),
      air: own(active).filter(item => item.state === 'leased').map(item => planeOf(item, runFor.get(String(item.id)), at)),
      holding: own(waiting).filter(item => item.state === 'needs_human').map(item => planeOf(item, null, at)),
      approach: own(waiting).filter(item => item.state === 'awaiting_review').map(item => planeOf(item, null, at)),
      refused: refused.filter(entry => entry.team === team).map(entry => refusalOf(entry, at)),
      landed: facts ? { finished: amount(facts.runs?.finished), failed: amount(facts.runs?.failed), stuck: amount(facts.runs?.stuck) } : null,
      trail: runs.slice(0, trailLimit).reverse().map(run => ({ id: String(run.id), tone: trailTone(run), label: `${run.role || 'Run'}: ${remark(run).text}` })),
      spend: facts ? { settledUsd: amount(facts.spend?.settledUsd), reservedUsd: amount(facts.spend?.reservedUsd) } : null,
      lastActivityAt: moment(facts?.lastActivityAt) ?? moment(runs[0]?.finishedAt),
    };
    const flown = (lane.landed?.finished ?? 0) > 0 || runs.some(run => (moment(run.finishedAt) ?? 0) > at - day);
    lane.parked = !lane.gate.length && !lane.air.length && !lane.holding.length && !lane.approach.length && !lane.refused.length && !flown;
    lane.tone = laneTone(lane);
    return lane;
  });
  const weight = lane => lane.holding.length * 1000 + lane.approach.length * 100 + lane.air.length * 10 + lane.gate.length;
  lanes.sort((a, b) => Number(a.parked) - Number(b.parked) || weight(b) - weight(a) || (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0) || a.team.localeCompare(b.team));

  const sum = pick => lanes.reduce((total, lane) => total + pick(lane), 0);
  const totals = {
    teams: lanes.length,
    flying: lanes.filter(lane => !lane.parked).length,
    gate: sum(lane => lane.gate.length),
    air: sum(lane => lane.air.length),
    holding: sum(lane => lane.holding.length),
    approach: sum(lane => lane.approach.length),
    refused: refused.length,
    longestHold: longest(lanes.flatMap(lane => lane.holding.map(entry => entry.waited))),
    finished: summary ? sum(lane => lane.landed?.finished ?? 0) : null,
    failed: summary ? sum(lane => lane.landed?.failed ?? 0) : null,
    settledUsd: summary ? sum(lane => lane.spend?.settledUsd ?? 0) : null,
    reservedUsd: summary ? sum(lane => lane.spend?.reservedUsd ?? 0) : null,
    stuckHolds: summary?.unsettled?.count ?? 0,
  };

  const departures = [
    ...running.map(run => ({ id: `r${run.id}`, at: moment(run.startedAt), ref: runRef(run), workItemId: String(run.workItemId), title: run.workItemTitle, team: run.team, role: [run.role, `Round ${run.round || 1}`].filter(Boolean).join(' · '), remark: remark(run) })),
    ...active.filter(item => item.state === 'queued').map(item => ({ id: `q${item.id}`, at: moment(item.createdAt), ref: workItemRef(item), workItemId: String(item.id), title: item.title, team: item.team, role: '', remark: { text: 'Queued', tone: 'neutral', fix: '' } })),
  ].sort((a, b) => (a.at ?? 0) - (b.at ?? 0)).slice(0, boardLimit);
  const arrivals = recent.slice(0, boardLimit).map(run => ({ id: `f${run.id}`, at: moment(run.finishedAt), ref: runRef(run), workItemId: String(run.workItemId), title: run.workItemTitle, team: run.team, role: run.role, remark: remark(run) }));

  const missing = [
    ...['waiting', 'active', 'running', 'recent', 'refused'].filter(group => now?.errors?.[group]),
    ...(summary ? [] : ['summary']),
  ];
  return { at, demo: Boolean(now?.demo), lanes, yours: yourLane(linked, at, permissions), totals, refused: refused.map(entry => refusalOf(entry, at)), departures, arrivals, missing };
}

/**
 * Whether the fleet has clear skies: at least one Team, and nothing at the gate, in the air, holding or on approach.
 * @param {object} model A `fleetModel` result.
 * @returns {boolean}
 */
export function clearSkies(model) {
  const { holding, approach, air, gate, teams } = model.totals;
  return Boolean(teams) && !holding && !approach && !air && !gate;
}

/**
 * One sentence over the whole fleet, the board's headline: what holds, what is on approach and what flies.
 * @param {object} model A `fleetModel` result.
 * @returns {string}
 */
export function fleetHeadline(model) {
  const { holding, approach, air, gate, flying, teams } = model.totals;
  if (!teams) return 'No Team is in the sky yet.';
  const parts = [
    holding ? `${holding} holding for you` : '',
    approach ? `${approach} on approach to your review` : '',
    air ? `${air} in the air` : '',
    gate ? `${gate} at the gate` : '',
  ].filter(Boolean);
  const fleet = flying === teams ? `${plural(teams, 'Team')} flying` : `${flying} of ${plural(teams, 'Team')} flying`;
  if (clearSkies(model)) return `Clear skies. ${fleet}, nothing waits.`;
  const joined = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
  return `${joined[0].toUpperCase()}${joined.slice(1)}. ${fleet}.`;
}

const cruise = () => `<svg class="fb-cruise" viewBox="0 0 168 64" aria-hidden="true" focusable="false"><g class="fb-cruise-air"><path class="fb-cruise-trail" d="M4 50 C 44 50, 76 34, 118 32"></path><g transform="translate(140 30)"><g class="fb-cruise-plane">${plane(44, 'fb-mark')}</g></g></g></svg>`;

const markSvg = className => `<svg class="${className}" viewBox="-16 -16 32 32" aria-hidden="true" focusable="false">${plane(28, 'fb-mark')}</svg>`;

function totalsMarkup(model) {
  const t = model.totals;
  const entry = (label, value, { tone = '', detail = '', id }) => `<div class="${cx('fb-total', tone ? `fb-tone-${tone}` : '')}"${id ? ` id="${id}"` : ''}><dt>${escape(label)}</dt><dd><span class="fb-total-value num">${escape(value)}</span>${detail ? `<span class="fb-total-detail">${escape(detail)}</span>` : ''}</dd></div>`;
  const spend = t.settledUsd === null ? 'Not known' : money(t.settledUsd);
  const held = t.reservedUsd ? `${money(t.reservedUsd)} held` : 'nothing held';
  return `<dl class="fb-totals">${[
    entry('Holding', String(t.holding), { tone: t.holding ? 'attention' : '', detail: t.longestHold !== null ? `longest wait ${compactDuration(t.longestHold)}` : 'needs you' }),
    entry('On approach', String(t.approach), { tone: t.approach ? 'review' : '', detail: 'your review' }),
    entry('In the air', String(t.air), { tone: t.air ? 'live' : '', detail: t.air ? 'agents working' : 'nothing working' }),
    entry('At the gate', String(t.gate), { detail: 'queued or proposed' }),
    entry('Landed · 24 h', t.finished === null ? '–' : String(t.finished), { detail: t.failed === null ? 'Not known' : t.failed ? `${t.failed} failed` : 'none failed' }),
    entry('Spend · 24 h', spend, { detail: t.stuckHolds ? `${held} · ${plural(t.stuckHolds, 'hold')} stuck` : held, tone: t.stuckHolds ? 'attention' : '' }),
  ].join('')}</dl>`;
}

const waitedFor = entry => entry.waited === null ? '' : `waiting ${compactDuration(entry.waited)}`;

function yourChip(entry, stage) {
  const sub = stage === 'holding' ? [waitedFor(entry), entry.reason?.chip] : stage === 'air' ? [entry.branch, entry.waited === null ? '' : `last heard ${compactDuration(entry.waited)} ago`] : [entry.branch, entry.waited === null ? '' : `idle ${compactDuration(entry.waited)}`];
  const label = `${entry.ref}: ${entry.title}.${entry.reason ? ` ${entry.reason.sentence} ${entry.reason.fix}` : ''}${entry.permission ? '' : ' Unfold does not run it.'}`;
  return `<li class="fb-chip-item"><a class="${cx('fb-chip', `is-${stage}`, 'is-yours')}" href="${escape(entry.href)}" title="${escape(label)}">${markSvg('fb-chip-mark')}<span class="fb-chip-text"><span class="fb-chip-ref">${escape(entry.ref)}</span><span class="fb-chip-title">${escape(entry.title)}</span>${sub.some(Boolean) ? `<span class="fb-chip-sub">${escape(sub.filter(Boolean).join(' · '))}</span>` : ''}</span></a>${entry.permission ? `<div class="fb-chip-answer"><span class="fb-chip-sub">${escape(entry.reason?.sentence ?? '')}</span>${permissionButtons(entry.permission, { prefix: 'fleet', size: 'xs' })}</div>` : ''}</li>`;
}

function yourCell(lane, stage) {
  const label = yourLabels[stage.id];
  const entries = lane[stage.id] ?? [];
  const head = `<span class="fb-cell-label">${escape(label || stage.label)}</span>`;
  if (!label) return `<li class="${cx('fb-cell', `is-${stage.id}`, 'is-yours-blank')}" aria-hidden="true"></li>`;
  const body = entries.length ? `<ul class="fb-chips">${entries.map(entry => yourChip(entry, stage.id)).join('')}</ul>` : `<span class="fb-empty">–</span>`;
  return `<li class="${cx('fb-cell', `is-${stage.id}`, entries.length ? 'has-entries' : '')}">${head}${body}</li>`;
}

function yourLaneMarkup(lane) {
  const live = lane.gate.length + lane.air.length + lane.holding.length;
  return `<li class="${cx('fb-lane', 'is-yours', `fb-tone-${lane.tone}`)}" aria-labelledby="fb-lane-yours"><div class="fb-lane-head"><h3 class="fb-lane-name" id="fb-lane-yours"><span class="fb-lane-dot" aria-hidden="true"></span>Your sessions</h3><p class="fb-lane-note">${escape(`${plural(live, 'session')} on your machine · not a Ploeg Run`)}</p></div><div class="fb-lane-sky"><ol class="fb-cells">${fleetStages.map(stage => yourCell(lane, stage)).join('')}</ol></div></li>`;
}

function chip(entry, stage) {
  const sub = stage === 'air' ? [entry.role, entry.seconds === null ? 'between Runs' : span(entry.seconds)]
    : stage === 'gate' ? [entry.proposed ? 'proposed' : 'queued', waitedFor(entry)]
    : stage === 'holding' ? [waitedFor(entry), entry.reason?.chip]
    : [waitedFor(entry), entry.round ? `Round ${entry.round}` : ''];
  const why = entry.reason ? ` ${entry.reason.sentence} ${entry.reason.action}` : '';
  const label = `${entry.ref}: ${entry.title}.${why}`;
  return `<li class="fb-chip-item"><a class="${cx('fb-chip', `is-${stage}`, entry.reads ? 'is-reader' : '')}" href="${escape(entry.href)}" title="${escape(label)}">${markSvg('fb-chip-mark')}<span class="fb-chip-text"><span class="fb-chip-ref">${escape(entry.ref)}</span><span class="fb-chip-title">${escape(entry.title)}</span>${sub.some(Boolean) ? `<span class="fb-chip-sub">${escape(sub.filter(Boolean).join(' · '))}</span>` : ''}</span></a></li>`;
}

const moreHref = { gate: 'queued', air: 'leased', holding: 'needs_human', approach: 'awaiting_review' };

function stageCell(lane, stage) {
  const head = `<span class="fb-cell-label">${escape(stage.label)}</span>`;
  if (stage.id === 'landed') {
    const landed = lane.landed;
    const stuck = landed?.stuck ? ` · <a class="fb-stuck" href="${escape(`#runs?team=${encodeURIComponent(lane.team)}&outcome=stuck&from=now-24h&to=now`)}" title="${escape(`${stuckFix}.`)}">${landed.stuck} stuck · see why</a>` : '';
    const count = landed ? `<span class="fb-landed-count num">${landed.finished}</span><span class="fb-landed-note">${landed.finished ? `${landed.failed ? `${landed.failed} failed` : 'none failed'}${stuck}` : 'no Run'}</span>` : '<span class="fb-landed-note">Not known</span>';
    const tones = lane.trail.reduce((counts, tick) => ({ ...counts, [tick.tone]: (counts[tick.tone] ?? 0) + 1 }), {});
    const said = Object.entries(tones).map(([tone, n]) => `${n} ${{ success: 'changed something', neutral: 'without a change', attention: 'stuck', failed: 'failed', machine: 'stopped by an infrastructure fault', live: 'running', review: 'reviewed' }[tone] ?? tone}`).join(', ');
    const trail = lane.trail.length ? `<span class="fb-trail" role="img" aria-label="${escape(`Last ${plural(lane.trail.length, 'Run')}, oldest first: ${said}`)}">${lane.trail.map(tick => `<span class="${cx('fb-tick', `is-${tick.tone}`)}" title="${escape(tick.label)}"></span>`).join('')}</span>` : '';
    return `<li class="fb-cell is-landed">${head}<span class="fb-landed">${count}</span>${trail}</li>`;
  }
  const entries = lane[stage.id];
  const shown = entries.slice(0, stageLimit);
  const rest = entries.length - shown.length;
  const extra = stage.id === 'gate' && lane.refused.length ? `<a class="fb-refused" href="#fb-refused" title="${escape(lane.refused.map(entry => `${entry.ref}: ${entry.why}`).join(' '))}">${escape(`${lane.refused.map(entry => entry.ref).join(', ')} could not start`)}</a>` : '';
  const lights = stage.id === 'approach' ? `<span class="${cx('fb-lights', entries.length ? 'is-on' : '')}" aria-hidden="true">${'<span class="fb-light"></span>'.repeat(5)}</span>` : '';
  const body = shown.length ? `<ul class="fb-chips">${shown.map(entry => chip(entry, stage.id)).join('')}</ul>` : `<span class="fb-empty">${stage.id === 'holding' ? 'Nothing holds' : stage.id === 'approach' ? 'Clear' : '–'}</span>`;
  const more = rest > 0 ? `<a class="fb-more" href="${escape(`#work?team=${encodeURIComponent(lane.team)}&lane=${moreHref[stage.id]}`)}">${escape(`${rest} more`)}</a>` : '';
  return `<li class="${cx('fb-cell', `is-${stage.id}`, entries.length || extra ? 'has-entries' : '')}">${head}${body}${more}${extra}${lights}</li>`;
}

function laneMarkup(lane, index) {
  const id = `fb-lane-${index}`;
  const path = '<svg class="fb-path" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path class="fb-path-line" d="M2 21 C 14 21, 22 6, 40 5 L 60 5 C 72 5, 80 19, 98 21"></path></svg>';
  return `<li class="${cx('fb-lane', `fb-tone-${lane.tone}`)}" aria-labelledby="${id}"><div class="fb-lane-head"><h3 class="fb-lane-name" id="${id}"><span class="fb-lane-dot" aria-hidden="true"></span>${escape(lane.team)}</h3></div><div class="fb-lane-sky">${path}<ol class="fb-cells">${fleetStages.map(stage => stageCell(lane, stage)).join('')}</ol></div></li>`;
}

/**
 * The airspace: one lane per flying Team, the five places across it on a climbing glide path, a plane per Work Item
 * that links to its page, approach lights that run while a pull request waits, and the Team's last Runs as a
 * contrail. Parked Teams are left out. The person's own live sessions, when any, fly a lane of their own above the
 * Teams, marked as theirs and not a Ploeg Run.
 * @param {object} model A `fleetModel` result.
 * @returns {string}
 */
export function airspace(model) {
  const flying = model.lanes.filter(lane => !lane.parked);
  const header = `<div class="fb-columns" aria-hidden="true"><span class="fb-columns-team">Team</span>${fleetStages.map(stage => `<span title="${escape(stage.hint)}">${escape(stage.label)}</span>`).join('')}</div>`;
  const lanes = flying.length ? `<ol class="fb-lanes" aria-label="Teams in the sky">${flying.map((lane, index) => laneMarkup(lane, index)).join('')}</ol>` : '<p class="fb-clear">Every Team is parked. Nothing flew in the last 24 hours.</p>';
  const yours = model.yours ? `<ol class="fb-lanes fb-lanes-yours" aria-label="Your own agent sessions">${yourLaneMarkup(model.yours)}</ol>` : '';
  return `<section class="fb-sky" aria-labelledby="fb-sky-title"><h2 class="fb-overline" id="fb-sky-title">Airspace</h2>${header}${yours}${lanes}</section>`;
}

function clock(at) {
  if (at === null) return '<span class="fb-clock is-empty">--:--</span>';
  const text = time(at);
  return `<time class="fb-clock" datetime="${escape(new Date(at).toISOString())}" title="${escape(dateTime(at))}"><span class="fb-flaps" aria-hidden="true">${[...text].map(char => `<span class="${cx('fb-flap', /\d/.test(char) ? '' : 'is-sep')}">${escape(char)}</span>`).join('')}</span><span class="sr-only">${escape(text)}</span></time>`;
}

/**
 * A flight information board, Departures or Arrivals, always on the night ground: time in flaps, Work Item, Team,
 * Role and a remark in its tone. Rows link to the Work Item.
 * @param {object[]} rows `departures` or `arrivals` of a `fleetModel` result.
 * @param {{ kind: 'departures'|'arrivals' }} options
 * @returns {string}
 */
export function flightBoard(rows, { kind }) {
  const title = kind === 'departures' ? 'Departures' : 'Arrivals';
  const note = kind === 'departures' ? 'Running now, then queued, oldest first' : 'Runs that finished, newest first';
  const id = `fb-board-${kind}`;
  const body = rows.length
    ? rows.map(row => `<tr><td class="fb-col-time">${clock(row.at)}</td><td class="fb-col-item"><a href="#work/${escape(encodeURIComponent(row.workItemId))}" class="fb-flight"><span class="fb-flight-ref">${escape(row.ref)}</span><span class="fb-flight-title">${escape(row.title)}</span></a></td><td class="fb-col-team"><span class="fb-team-name">${escape(row.team)}</span>${row.role ? `<span class="fb-team-role">${escape(row.role)}</span>` : ''}</td><td class="fb-col-remark"><span class="${cx('fb-remark', `is-${row.remark.tone}`)}">${escape(row.remark.text)}</span>${row.remark.fix ? `<span class="fb-remark-fix">${escape(row.remark.fix)}</span>` : ''}</td></tr>`).join('')
    : `<tr><td class="fb-board-empty" colspan="4">${kind === 'departures' ? 'No departures. Nothing runs or waits for a worker.' : 'No arrivals yet.'}</td></tr>`;
  return `<section class="fb-board" aria-labelledby="${id}"><header class="fb-board-head">${markSvg('fb-board-mark')}<h2 class="fb-board-title" id="${id}">${title}</h2><p class="fb-board-note">${escape(note)}</p></header><div class="fb-board-scroll" role="region" aria-labelledby="${id}" tabindex="0"><table class="fb-fids"><thead><tr><th scope="col">Time</th><th scope="col">Work Item</th><th scope="col">Team · Role</th><th scope="col">Remark</th></tr></thead><tbody>${body}</tbody></table></div></section>`;
}

/**
 * The tracker tasks Ploeg could not start: each one's reference, title, Team, how long ago it was refused, and in
 * plain words why and what fixes it. Empty when Ploeg refused nothing.
 * @param {object[]} refused `refused` of a `fleetModel` result.
 * @returns {string}
 */
export function refusedList(refused) {
  if (!refused.length) return '';
  const row = entry => `<li class="fb-refusal"><span class="fb-refusal-head">${entry.href ? `<a class="fb-refusal-ref" href="${escape(entry.href)}" target="_blank" rel="noopener noreferrer">${escape(entry.ref)}</a>` : `<span class="fb-refusal-ref">${escape(entry.ref)}</span>`}<span class="fb-refusal-title">${escape(entry.title)}</span><span class="fb-refusal-meta">${escape([entry.team, entry.waited === null ? '' : `refused ${compactDuration(entry.waited)} ago`].filter(Boolean).join(' · '))}</span></span><span class="fb-refusal-why">${escape(entry.why)}</span></li>`;
  return `<section class="fb-refusals" id="fb-refused" aria-labelledby="fb-refused-title"><h2 class="fb-overline" id="fb-refused-title">${escape(`Could not start · ${refused.length}`)}</h2><p class="fb-refusals-note">Ploeg queued nothing for these tracker tasks. Fix the task, then take it off the Team and assign it again.</p><ul class="fb-refusal-list">${refused.map(row).join('')}</ul></section>`;
}

const missingWords = { waiting: 'what waits on you', active: 'what runs and is queued', running: 'running Runs', recent: 'finished Runs', refused: 'refused tasks', summary: 'the 24-hour Team summary' };

/**
 * The fleet board: the headline and totals, the airspace with every Team, and the departures and arrivals boards.
 * The Now page shows it in place of the desk while the `now.fleet` Labs flag is on and the person picked Fleet.
 * @param {object} model A `fleetModel` result.
 * @returns {string}
 */
export function fleetBoard(model) {
  const missing = model.missing.length ? `<p class="fb-missing" role="status">Ploeg could not list ${escape(model.missing.map(group => missingWords[group] ?? group).join(', '))}. Counts that depend on it may be short.</p>` : '';
  const waits = model.totals.holding + model.totals.approach;
  const desk = waits ? `<button type="button" class="button secondary sm fb-desk" data-action="now-mode" data-id="desk">${escape(`${plural(waits, 'Work Item')} ${waits === 1 ? 'waits' : 'wait'} on you · Open the desk`)}</button>` : '';
  return `<article class="fb" data-live="fleet-board"><header class="fb-head"><div class="fb-head-text"><p class="fb-overline">Fleet</p><p class="fb-headline">${escape(fleetHeadline(model))}</p></div>${clearSkies(model) ? cruise() : ''}${desk}</header>${model.demo ? demoNote() : ''}${missing}${totalsMarkup(model)}${refusedList(model.refused)}${airspace(model)}<div class="fb-boards">${flightBoard(model.departures, { kind: 'departures' })}${flightBoard(model.arrivals, { kind: 'arrivals' })}</div></article>`;
}
