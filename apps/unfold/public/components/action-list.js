import { opening } from '../core/agent-text.js';
import { escape } from '../core/dom.js';
import { elapsedTag } from '../core/elapsed.js';
import { dateTime, duration, plural, time } from '../core/format.js';
import { icon } from '../core/icons.js';
import { actionCounts } from '../core/action-lines.js';
import { planStep } from '../core/latest-output.js';

const textLength = 180;
const shownOutput = 12;
const shownLines = 60;
const longSeconds = 60;
const labelOnly = /^\s*\*{0,2}Reasoning\*{0,2}:\s*/;
const listMark = /^\s*(?:[-*+]|#{1,6})\s+/;
const diffLine = Object.freeze([[/^\+(?!\+\+ )/, 'added'], [/^-(?!-- )/, 'removed'], [/^@@/, 'place'], [/^(?:edit|new file|delete|move) \S/, 'place']]);

const written = text => String(text ?? '').replace(labelOnly, '').replace(listMark, '').trim();
const lasted = seconds => seconds !== null && seconds !== undefined ? duration(seconds) || '0 s' : '';
const clock = at => at === null || at === undefined ? '' : time(at, { seconds: true });
const part = (name, html, tag = 'span', extra = '') => html ? `<${tag} class="action-list-${name}"${extra}>${html}</${tag}>` : '';

const lineText = html => part('line', html);

function wordsMarkup({ did, doing, what, mono, more }, { running = false } = {}) {
  const verb = running ? doing : did;
  const thing = part(mono ? 'what is-command' : 'what', escape(what), 'span', ' data-private');
  return `${lineText(`${part('did', escape(verb))}${verb && thing ? ' ' : ''}${thing}`)}${more ? ` ${part('more-calls', escape(`and ${more} more`))}` : ''}`;
}

function changedMarkup(lines) {
  if (!lines || !(lines.added || lines.removed)) return '';
  const sides = [[lines.added, '+', 'added'], [lines.removed, '−', 'removed']].filter(([count]) => count > 0);
  return part('lines', `<span class="sr-only">${escape(sides.map(([count, , word]) => `${plural(count, 'line')} ${word}`).join(', '))}</span><span aria-hidden="true">${sides.map(([count, sign]) => `${sign}${count}`).join(' ')}</span>`);
}

const outcomes = Object.freeze({ passed: 'Passed', failed: 'Failed', expected: 'Failed as expected' });

function endMarkup(row, now) {
  const outcome = row.expected ? outcomes.expected : row.trouble ? outcomes.failed : row.tests ? outcomes[row.tests] : '';
  const took = row.running ? elapsedTag(row.at, now) : row.seconds >= longSeconds ? escape(lasted(row.seconds)) : '';
  return part('end', `${row.count ? part('count', escape(row.count)) : ''}${changedMarkup(row.lines)}${part(row.trouble ? 'outcome is-failed' : 'outcome', outcome)}${part('took', took)}`);
}

const titleOf = row => row.at === null || row.at === undefined ? '' : ` title="${escape(dateTime(row.at))}"`;

function line(row, { text, kind, body = '', open = false, id, now }) {
  const facts = `${row.trouble ? ' data-trouble' : ''}${row.change ? ' data-change' : ''}${row.running ? ' data-running' : ''}`;
  const shown = `<span class="action-list-text">${text}</span>${body ? icon('chevron') : ''}${endMarkup(row, now)}`;
  if (!body) return `<li class="action-list-item is-${kind}"${facts}><div class="action-list-row"${titleOf(row)}>${shown}</div></li>`;
  return `<li class="action-list-item is-${kind}"${facts}><details id="${escape(id)}"${open ? ' open' : ''}><summary class="action-list-row"${titleOf(row)}>${shown}</summary>${body}</details></li>`;
}

function printed(lines, edit) {
  if (!edit) return escape(lines.join('\n'));
  return lines.map(text => { const kind = diffLine.find(([pattern]) => pattern.test(text))?.[1]; return kind ? `<span class="action-list-${kind}">${escape(text)}</span>` : escape(text); }).join('\n');
}

function outputMarkup(row, id) {
  if (!row.output) return '';
  const lines = row.output.split('\n');
  const edit = Boolean(row.lines);
  const from = lines.length > shownOutput + 3 ? edit ? 0 : lines.length - shownOutput : 0;
  const upTo = edit && lines.length > shownOutput + 3 ? shownOutput : lines.length;
  const fold = (rest, words) => `<details class="action-list-more" id="${escape(id)}-more"><summary>${escape(plural(rest.length, words))}</summary><pre data-private>${printed(rest, edit)}</pre></details>`;
  return `${from ? fold(lines.slice(0, from), 'earlier line') : ''}<pre data-private>${printed(lines.slice(from, upTo), edit)}</pre>${upTo < lines.length ? fold(lines.slice(upTo), 'more line') : ''}${row.clipped ? '<p class="action-list-note">Ploeg kept only a part of this.</p>' : ''}`;
}

function callBody(row, id) {
  const files = row.paths.length && !row.command ? `<p class="action-list-files" data-private>${row.paths.map(path => `<span>${escape(path)}</span>`).join('')}</p>` : '';
  const command = row.command ? `<pre class="action-list-command" data-private>${escape(row.command)}</pre>` : '';
  const output = outputMarkup(row, id);
  if (!command && !output && row.paths.length < 2) return '';
  const when = [clock(row.at), row.running ? '' : row.seconds === null ? '' : `took ${lasted(row.seconds)}`].filter(Boolean).join(', ');
  return `<div class="action-list-open">${when ? `<p class="action-list-note">${escape(when)}</p>` : ''}${files}${command}${output}</div>`;
}

function textRow(row, id, now) {
  const text = written(row.text);
  const short = opening(text, textLength);
  const whole = short === text.replace(/\s+/g, ' ');
  return line(row, { kind: row.type, id, now, text: `<span class="action-list-line" data-private>${escape(short)}</span>`, body: whole ? '' : `<div class="action-list-open" data-private><p class="action-list-words">${escape(text)}</p></div>` });
}

function groupRow(row, base, now) {
  const inner = `<ol class="action-list-group">${row.rows.map(each => itemMarkup(each, base, now)).join('')}</ol>`;
  return line({ ...row, count: plural(row.calls, 'action') }, { kind: 'group', id: `${base}-${row.key}-all`, now, text: wordsMarkup(row.words), body: inner });
}

function endRow(row, id, now) {
  const words = [row.reason, row.note].filter(Boolean).map(text => `<p class="action-list-words" data-private>${escape(text)}</p>`).join('');
  const body = words || row.output ? `<div class="action-list-open">${words}${outputMarkup({ ...row, lines: null }, id)}</div>` : '';
  return line(row, { kind: 'end', id, now, text: lineText(escape(row.title)), body, open: true });
}

function itemMarkup(row, base, now) {
  const id = `${base}-${row.key}`;
  if (row.type === 'group') return groupRow(row, base, now);
  if (row.type === 'call') return line(row, { kind: 'call', id, now, text: wordsMarkup(row.words, row), body: callBody(row, id), open: row.trouble });
  if (row.type === 'end') return endRow(row, id, now);
  if (row.type === 'stage') return `<li class="action-list-item is-stage"><div class="action-list-row"><span class="action-list-text"><span class="action-list-line" data-private>${escape(written(row.text) || 'Stage')}</span></span>${part('end', part('took', escape(clock(row.at))))}</div></li>`;
  if (row.type === 'note') return line({ ...row, seconds: null }, { kind: 'note', id, now, text: lineText(escape(row.text)), body: row.note ? `<div class="action-list-open"><p class="action-list-words" data-private>${escape(row.note)}</p></div>` : '' });
  if (row.type === 'gap') return line({ at: row.at }, { kind: 'gap', now, text: lineText(escape(row.text)) });
  return textRow(row, id, now);
}

/**
 * What an agent did, one quiet line per action: dim what it did, bright what it did it to. A line opens to its whole
 * command, its output and its time, and has an arrow only when there is something to open. What went wrong stands open.
 * Of a long list the newest lines show and the earlier ones fold, with their number of errors.
 * @param {object[]} lines The result of `actionLines`.
 * @param {{ id: string, label?: string, now?: number, whole?: boolean, extra?: string }} options `id` starts the id of every line, so an open one stays open when the page is drawn again. `whole` folds no earlier lines. `extra` is markup of list items after the last line.
 * @returns {string}
 */
export function actionList(lines, { id, label = 'What the agent did', now = Date.now(), whole = false, extra = '' }) {
  const from = !whole && lines.length > shownLines * 1.5 ? lines.length - shownLines : 0;
  const draw = rows => rows.map(row => itemMarkup(row, id, now)).join('');
  const { trouble } = actionCounts(lines.slice(0, from));
  const earlier = from ? `<details class="action-list-earlier" id="${escape(id)}-earlier"><summary>${escape(`Show ${plural(from, 'earlier line')}${trouble ? `, with ${plural(trouble, 'error')}` : ''}`)}</summary><ol class="action-list">${draw(lines.slice(0, from))}</ol></details>` : '';
  return `${earlier}<ol class="action-list" aria-label="${escape(label)}">${draw(lines.slice(from))}${extra}</ol>`;
}

const stepGlyphs = Object.freeze({ completed: 'check-circle', in_progress: 'circle-half', pending: 'circle' });
const stepWords = Object.freeze({ completed: 'Done', in_progress: 'In progress', pending: 'To do' });

/**
 * The agent's own plan as one line, the step it is at, that opens to every step. '' without a plan.
 * @param {{ content: string, status: string }[]|null} plan
 * @param {{ id: string }} options
 * @returns {string}
 */
export function actionPlan(plan, { id }) {
  if (!plan?.length) return '';
  const done = plan.filter(step => step.status === 'completed').length;
  const at = planStep(plan);
  const steps = plan.map(step => `<li class="action-list-step is-${stepWords[step.status] ? step.status.replace('_', '-') : 'pending'}">${icon(stepGlyphs[step.status] ?? 'circle')}<span class="sr-only">${escape(stepWords[step.status] ?? stepWords.pending)}: </span><span>${escape(step.content)}</span></li>`).join('');
  return `<details class="action-list-plan" id="${escape(id)}"><summary class="action-list-row"><span class="action-list-text">${wordsMarkup({ did: 'Plan', what: at ? at.text : 'every step done' })}</span>${icon('chevron')}${part('end', escape(`${done} of ${plan.length} done`))}</summary><ol class="action-list-steps" data-private>${steps}</ol></details>`;
}

/**
 * The one line that says what a working agent is at: who, what it does now, how many actions it did and for how long.
 * Without `doing` it says that the agent is at work, and what nobody counted stays out.
 * @param {{ role?: string, doing?: string, actions?: number|null, since?: string|number|null, now?: number }} agent
 * @returns {string}
 */
export function actionNow({ role = '', doing = '', actions = null, since = null, now = Date.now() }) {
  const counted = Number.isInteger(actions) && actions > 0 ? escape(`(${plural(actions, 'action')})`) : '';
  const measured = [counted, elapsedTag(since, now)].filter(Boolean).join(' ');
  return `<p class="action-list-now"><span class="action-list-live" aria-hidden="true"></span><span class="action-list-doing"><span class="action-list-line">${role ? `<strong>${escape(role)}</strong> ` : ''}<span data-private>${escape(doing || 'At work')}</span></span> ${part('count', measured)}</span></p>`;
}
