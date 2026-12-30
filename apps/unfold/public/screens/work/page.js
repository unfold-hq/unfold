import { changeRequest } from '../../core/change-request.js';
import { askedPicture } from '../../core/asked-picture.js';
import { icon } from '../../core/icons.js';
import { personNotesMarkup } from '../../core/person-notes.js';
import { button } from '../../core/ui.js';
import { tripwireCheckLabel } from '../../core/tripwire.js';
import { containmentHeadline, needsContainment } from '../../live/containment.js';
import { clock, currentMove, cx, escape, healthTone, healthWarning, liveSentence, moveWords, span, tokens, usd } from '../../live/parts.js';
import { stepRows } from './steps.js';
import { workLog } from '../../live/work-log.js';
import { intentBar } from './talk.js';

const longTask = 700;
const toneGlyphs = Object.freeze({ success: 'check-circle', danger: 'x-circle', attention: 'alert', neutral: 'help-circle' });
const conditionGlyphs = Object.freeze({ proven: 'check-circle', claimed: 'circle-half', running: 'clock', open: 'circle' });
const conditionWords = Object.freeze({ proven: 'proven', claimed: 'said, not proven', running: 'being checked', open: 'not proven' });

function header(view, pullRequest) {
  const { live, origin, task } = view;
  const where = [live.repo ? `${live.repo}${live.base ? ` into ${live.base}` : ''}` : '', `Team ${live.team}`].filter(Boolean).join(' · ');
  const source = task.url ? `<a href="${escape(task.url)}" target="_blank" rel="noopener noreferrer" data-link-out="tracker">${escape(origin.label)}${icon('external')}</a>` : `<span>${escape(origin.label)}</span>`;
  return `<header class="wp-head"><p class="wp-meta">${source}<span>${escape(where)}</span>${pullRequest ? `<a href="${escape(pullRequest)}" target="_blank" rel="noopener noreferrer" data-link-out="pr">${escape(changeRequest(pullRequest).name)}${icon('external')}</a>` : ''}</p><h1 class="lv-page-title wp-title" id="lv-page-title-${escape(view.id)}" tabindex="-1">${escape(view.title)}</h1></header>`;
}

function workingState(live, alerted) {
  const role = live.running.role.toLowerCase();
  const warning = alerted ? '' : healthWarning(live.health);
  const doing = moveWords(currentMove(live)?.title ?? '');
  const tone = alerted ? 'live' : healthTone(live.health);
  const now = doing ? `Now: ${doing}${/[.!?…]$/.test(doing) ? '' : '.'}` : live.transcriptMissing ?? '';
  if (warning) return { head: `The ${role} is at work, but look at this`, sub: [warning, now].filter(Boolean).join(' '), tone };
  return { head: `The ${role} is at work`, sub: [now, alerted ? '' : 'Nothing is needed from you.'].filter(Boolean).join(' '), tone };
}

function plainState(live, { alert, explained }) {
  const { head, sub, tone } = live.running ? workingState(live, Boolean(alert)) : liveSentence(live);
  return { head: head.replace(/\.$/, ''), sub: explained && !live.running ? '' : escape(sub), tone };
}

const changesFiles = new Set(['edit', 'delete', 'move']);

function warnings(live) {
  const alarmed = Boolean(live.guard?.signals.length || live.guard?.drift?.length) || ['watch', 'off_track'].includes(live.health?.health);
  if (!needsContainment(live) || !alarmed) return '';
  const calls = new Map(live.moves.flatMap(move => move.calls).map(call => [call.id, call]));
  const tried = (live.guard?.signals ?? []).map(signal => {
    const call = calls.get(signal.callId);
    return { at: signal.at, label: signal.label, code: (call && changesFiles.has(call.kind) ? call.paths[0] : call?.input) || signal.evidence, end: signal.blocked ? 'Blocked' : 'Not blocked', held: signal.blocked };
  });
  const scored = (live.tripwire ?? []).map(hit => ({ at: hit.at, label: tripwireCheckLabel(hit.check), code: hit.excerpt, end: hit.demo ? 'Example' : '' }));
  const judged = (live.judgements ?? []).filter(entry => entry.health !== 'on_track').slice(-1).map(entry => ({ at: entry.at, label: entry.reason, code: '', end: 'Says an AI judge' }));
  const rows = [...tried, ...scored, ...judged].sort((a, b) => (a.at ?? 0) - (b.at ?? 0)).map(row => `<li><span class="wp-line-time">${escape(clock(row.at))}</span><span class="wp-warn-what"><strong data-private>${escape(row.label)}</strong>${row.code ? `<code data-private>${escape(row.code)}</code>` : ''}</span><span class="${cx('wp-warn-end', row.held ? 'is-held' : '')}">${escape(row.end)}</span></li>`).join('');
  return `<section class="wp-warn" aria-labelledby="wp-warn-${escape(live.id)}"><h2 id="wp-warn-${escape(live.id)}">${icon('alert')}${escape(containmentHeadline(live))}</h2>${rows ? `<ol>${rows}</ol>` : ''}<p class="wp-hint">A pattern in what the agent did matched. That is a reason to look, not proof. The agent goes on until you stop it.</p></section>`;
}

function verdict(view, { state, actions, more, alert, explained }) {
  const said = state ?? plainState(view.live, { alert, explained });
  const extra = more ? `<details class="wp-more" id="wp-actions-${escape(view.id)}"><summary>More${icon('chevron-down')}</summary><div class="wp-more-body">${more}</div></details>` : '';
  return `<section class="${cx('wp-verdict', `is-${said.tone}`)}" aria-label="Where it stands"><div class="wp-verdict-text"><p class="wp-verdict-head">${said.tone === 'live' ? '<span class="wp-step-live" aria-hidden="true"></span>' : ''}<strong>${escape(said.head)}</strong></p>${said.sub ? `<p class="wp-verdict-sub">${said.sub}</p>` : ''}</div>${actions || extra ? `<div class="wp-verdict-actions">${actions}${extra}</div>` : ''}</section>`;
}

function conditions(view, unnamed) {
  const { proofsReported } = view.brief;
  const list = view.brief.conditions.filter(({ text }) => !unnamed || unnamed.includes(text));
  if (!list.length) return '';
  const partly = list.length < view.brief.conditions.length;
  const rows = list.map(condition => `<li class="is-${condition.state}">${icon(conditionGlyphs[condition.state])}<span data-private>${escape(condition.text)}${proofsReported ? `<small>${escape([conditionWords[condition.state], ...condition.proofs, condition.note].filter(Boolean).join(' · '))}</small>` : ''}</span></li>`).join('');
  return `<h3 class="wp-label">Done when</h3><ul class="wp-conditions">${rows}</ul>${proofsReported ? '' : `<p class="wp-hint">${partly ? 'The pull request does not name these in the same words.' : 'No agent proved these one by one.'} Check them while you look.</p>`}`;
}

function asked(view, { reader, unnamed = null }, render) {
  const { text, conditions: list } = view.brief;
  const words = text ? render(text) : `<p class="wp-hint">${list.length ? 'The task says only when it is done.' : 'The task has no description. The agents had only its title.'}</p>`;
  const body = `<div class="prose wp-prose" data-private>${words}</div>`;
  const shown = text.length > longTask ? `<details class="wp-long" id="wp-task-${escape(view.id)}"><summary><span class="wp-long-closed">Read the whole task</span><span class="wp-long-open">Show less</span></summary>${body}</details>` : body;
  const notes = personNotesMarkup(view.task.notes ?? [], { viewer: reader, open: true, id: `wp-asked-${view.id}`, now: view.live.now });
  return `<div class="wp-asked"><h3 class="wp-label">Asked</h3>${shown}${conditions(view, unnamed)}${notes}${askedPicture(view.id, view.task.files)}</div>`;
}

function proofRow(row) {
  const go = row.runId ? button({ label: row.key === 'reviewer' ? 'Read it' : 'Show in the log', size: 'xs', variant: 'ghost', action: 'work-run', data: { id: row.runId } }) : '';
  return `<li class="wp-proof-row" data-tone="${row.tone}"><span class="wp-proof-mark" aria-hidden="true">${icon(toneGlyphs[row.tone] ?? 'help-circle')}</span><span class="wp-proof-about">${escape(row.about)}</span><span class="wp-proof-answer"><strong>${escape(row.answer)}</strong>${row.evidence ? `<span>${escape(row.evidence)}</span>` : ''}</span>${go}</li>`;
}

function judged(view, extras, render) {
  const { delivered, proof = [], shown = '', look = '', findings = '' } = extras;
  const both = Boolean(delivered);
  const title = !proof.length ? 'The task' : view.live.landed ? 'What went in' : 'Is it good?';
  const done = both ? `<div class="wp-delivered"><h3 class="wp-label">${escape(delivered.label)}</h3>${delivered.body}<p class="wp-hint">${escape(delivered.caveat)}</p></div>` : '';
  const rows = proof.length ? `<ul class="wp-proof" aria-label="What speaks for and against it">${proof.map(proofRow).join('')}</ul>` : '';
  return `<section class="wp-judge" id="work-proof" aria-labelledby="work-proof-title"><header class="wp-section-head"><h2 id="work-proof-title">${title}</h2></header><div class="${cx('wp-compare', both ? 'is-split' : '')}">${asked(view, extras, render)}${done}</div>${shown ? `<div class="wp-shown">${shown}</div>` : ''}${rows}${look ? `<div class="wp-look">${look}</div>` : ''}${findings}</section>`;
}

/**
 * What a Work Item cost, as one amount and one sentence that says what the amount means. An amount of zero with tokens
 * behind it is named for what it is, and no reported cost is never shown as zero.
 * @param {object} live A `liveModel` result.
 * @param {{ demo?: boolean }} [options]
 * @returns {{ value: string, means: string }}
 */
export function costWords(live, { demo = false } = {}) {
  if (demo) return { value: 'Nothing', means: 'This is the demo: no model was called.' };
  const { spend } = live;
  const read = live.tokens.in === null ? '' : `${tokens(live.tokens.in)} tokens read, ${tokens(live.tokens.out)} written.`;
  const working = Boolean(live.running) || ['queued', 'ingested', 'leased'].includes(live.state);
  const budget = spend.budgetUsd ? `${working ? 'This attempt may cost at most' : 'The limit was'} ${usd(spend.budgetUsd)}.` : '';
  if (spend.usd === null) return { value: 'Not known', means: [live.runs.length ? 'No agent reported what it cost.' : 'No agent has worked yet.', budget].filter(Boolean).join(' ') };
  if (spend.usd === 0) return { value: usd(0), means: ['The model charged nothing, which is normal for a model on your own hardware.', read].filter(Boolean).join(' ') };
  const missing = spend.unreportedRuns ? `${spend.unreportedRuns} ${spend.unreportedRuns === 1 ? 'agent has' : 'agents have'} not reported yet.` : '';
  return { value: usd(spend.usd), means: [spend.over ? `Over the budget of ${usd(spend.budgetUsd)}.` : budget, missing, read].filter(Boolean).join(' ') };
}

function timeWords(live) {
  if (!live.runs.length) return null;
  const attempts = live.attempts.length;
  const started = live.runs.filter(run => run.startedAt !== null).length;
  const agents = `${started} agent ${started === 1 ? 'run' : 'runs'}${attempts > 1 ? ` in ${attempts} attempts` : ''}.`;
  const lost = live.time.lost >= 60 ? `${span(live.time.lost)} was lost to machines that failed.` : '';
  return { value: span(live.time.agent), means: [agents, lost].filter(Boolean).join(' ') };
}

function figure({ about, value, means }) {
  return `<div class="wp-figure"><dt>${escape(about)}</dt><dd><strong class="num">${escape(value)}</strong><span>${escape(means)}</span></dd></div>`;
}

function took(view, { change = null, own = null, demo = false }) {
  const { live } = view;
  const time = timeWords(live);
  const figures = [
    time ? { about: 'Agent time', ...time } : null,
    live.runs.length ? { about: 'Cost', ...costWords(live, { demo }) } : null,
    change ? { about: 'Size of the change', ...change } : null,
    own ? { about: 'Claude Code of people', ...own } : null,
  ].filter(Boolean);
  return figures.length ? `<section class="wp-took" aria-label="What it took"><dl>${figures.map(figure).join('')}</dl></section>` : '';
}

const fold = (id, title, body) => body ? `<details class="wp-fold" id="${escape(id)}"><summary>${escape(title)}${icon('chevron-down')}</summary><div class="wp-fold-body">${body}</div></details>` : '';

/**
 * The Work Item page. It answers two questions in order: what waits for you, and
 * is this good. One sentence with the button that fits; the steps with the time each took; what was asked next to what
 * was delivered with what speaks for and against it; what it took; one log; and one place to talk to the agents. While
 * agents work, or when they stopped, the log comes before the task, because then the question is what happens.
 * @param {object} view A `workView` result.
 * @param {object} extras
 * @param {object} extras.detail The Ploeg Work Item detail.
 * @param {string} [extras.pullRequest] The address of the pull request, when there is one.
 * @param {object[]} extras.runs Its Runs.
 * @param {object|null} [extras.card] The delivery facts, when they loaded.
 * @param {{ head: string, sub: string, tone: string }} [extras.state] The sentence at the top, its `sub` as HTML; without it the live sentence.
 * @param {string} [extras.actions] The buttons beside that sentence.
 * @param {string} [extras.more] The rarely used actions behind More.
 * @param {boolean} [extras.explained] Whether the decision box says why it stands still, so the sentence does not.
 * @param {string} [extras.alert] What calls a person to the page now.
 * @param {string} [extras.decision] The app's decision box.
 * @param {string} [extras.versions] The versions of this task side by side, when several agents build it.
 * @param {{ label: string, body: string, caveat: string }|null} [extras.delivered] The writer's account.
 * @param {object[]} [extras.proof] `reviewProof` rows, for a change that waits for a person or went in.
 * @param {string} [extras.shown] The film, the pictures and the result per criterion that show the change.
 * @param {string[]|null} [extras.unnamed] The conditions of the task the shown criteria do not name; null lists them all.
 * @param {string} [extras.look] Where to look first and the words that change.
 * @param {string} [extras.findings] What agent reviewers found.
 * @param {{ value: string, means: string }|null} [extras.change] The size of the change.
 * @param {{ value: string, means: string }|null} [extras.own] The cost of linked sessions.
 * @param {string} [extras.claudeCode] The card for the person's own Claude Code.
 * @param {string} [extras.record] What Ploeg and Unfold keep of it beside this page, folded.
 * @param {{ decision?: string, actions?: string, evidence?: string, evidenceLabel?: string, side?: string }|null} [extras.session]
 * @param {Map<string, object>|null} [extras.transcripts]
 * @param {(run: object) => object} extras.runTone
 * @param {(runId: string) => string} [extras.runFacts]
 * @param {'all'|'trouble'|'change'} [extras.filter]
 * @param {'steer'|'ask'|'context'} [extras.intent]
 * @param {string|null} [extras.openAgent] The Run whose agent a person opened under the steps, or `none`.
 * @param {object[]} [extras.teamRoles] The Roles of the Team, for an agent that waits.
 * @param {Map<string, object>|null} [extras.health] What Unfold read about every working Run.
 * @param {{ id?: string }|null} [extras.reader]
 * @param {(text: string) => string} [render] The task's Markdown renderer.
 * @returns {string}
 */
export function workPage(view, extras, render = text => `<p>${escape(text)}</p>`) {
  const { live } = view;
  const session = extras.session ?? null;
  const decision = `${session?.decision ?? ''}${extras.decision ?? ''}`;
  const judge = judged(view, extras, render);
  const log = workLog(view, { runs: extras.runs, transcripts: extras.transcripts, runTone: extras.runTone, runFacts: extras.runFacts, filter: extras.filter });
  const effort = took(view, extras);
  const judgeFirst = Boolean(extras.proof?.length) || !live.runs.length;
  const parts = judgeFirst ? [judge, effort, log] : [effort, log, judge];
  const rest = [
    fold(`wp-session-${view.id}`, session?.evidenceLabel || 'Evidence', session?.evidence),
    fold(`wp-session-side-${view.id}`, 'Budget and settings of the session', session?.side),
    extras.claudeCode ?? '',
    extras.record ? `<section class="wp-record" aria-labelledby="wp-record-${escape(view.id)}"><header class="wp-section-head"><h2 id="wp-record-${escape(view.id)}">On record</h2></header>${extras.record}</section>` : '',
  ].join('');
  return `<div class="lv-page-frame"><article class="lv lv-page wp" data-live="work-page" aria-labelledby="lv-page-title-${escape(view.id)}">${header(view, extras.pullRequest)}${extras.alert ?? ''}${verdict(view, { state: extras.state, actions: `${extras.actions ?? ''}${session?.actions ?? ''}`, more: extras.more, alert: extras.alert, explained: extras.explained })}${stepRows(extras.detail, { card: extras.card ?? null, now: live.now, openAgent: extras.openAgent, roles: extras.teamRoles, health: extras.health })}${warnings(live)}${decision ? `<div class="wp-decision">${decision}</div>` : ''}${extras.versions ?? ''}${parts.join('')}<section class="wp-talk" aria-label="Talk to the agents">${intentBar(view, { id: `wp-intent-${view.id}`, mode: extras.intent })}</section>${rest}</article></div>`;
}
