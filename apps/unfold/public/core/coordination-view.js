import { escape } from './dom.js';
import { namedDate, plural } from './format.js';
import { button, callout, demoNote, disclosure, iconButton, section, timeAgo } from './ui.js';

/** How much a person can tell every agent at once. */
export const coordinationWords = 1000;

const link = (id, title) => id ? `<a href="#work/${escape(id)}">${escape(title || `Work Item ${id}`)}</a>` : escape(title);
const words = text => `<p data-private class="project-message-text">${escape(text)}</p>`;
const answerer = message => ({ coordinator: 'The coordinator', agent: `The agent of ${message.toTitle || 'the other task'}`, person: 'A person' })[message.by] ?? message.by;

const heading = {
  question: message => message.to ? `${link(message.from, message.fromTitle)} asks ${link(message.to, message.toTitle)}` : `${link(message.from, message.fromTitle)} asks`,
  tell: message => `${link(message.from, message.fromTitle)} tells ${link(message.to, message.toTitle)}`,
  said: message => `${link(message.from, message.fromTitle)} tells every agent of ${message.toTitle ? `the Epic ${escape(message.toTitle)}` : 'this project'}`,
  decision: message => message.from ? `Decided for ${link(message.from, message.fromTitle)}, shared with every agent` : `${escape(message.by)} tells every agent`,
  delivered: message => `${link(message.from, message.fromTitle)} is merged, shared with every agent`,
};

/** Where a message is, in words, or '' when its heading says it all. */
export function messageStanding(message) {
  if (message.state === 'missed') return `Not passed on. ${message.reason}`.trim();
  if (message.state === 'person') return `Waits for a person. ${message.reason}`.trim();
  if (message.state === 'asked') return message.reason || 'Waits for the agent of the other task.';
  if (message.state === 'waiting') return message.kind === 'question' ? 'The coordinator looks for an answer.' : 'On its way.';
  if (message.state === 'proposed') return 'The coordinator found an answer. Send it?';
  return message.state === 'answering' ? 'The answer is on its way.' : '';
}

const evidence = quotes => quotes.length ? `<ul class="project-message-quotes">${quotes.map(quote => `<li><q data-private>${escape(quote.words)}</q> <span class="meta">${escape(quote.source)}</span></li>`).join('')}</ul>` : '';

function row(message, mayEdit) {
  const standing = messageStanding(message);
  const answer = message.answer ? `<div class="project-message-answer"><p class="meta">${escape(answerer(message))} ${message.state === 'proposed' ? 'proposes' : 'answered'}</p>${words(message.answer)}${evidence(message.quotes)}</div>` : '';
  const choices = message.state === 'proposed' && mayEdit ? `<div class="project-actions">${button({ label: 'Send the answer', size: 'sm', variant: 'primary', action: 'coordination-send', data: { message: message.id } })}${button({ label: 'Answer it myself', size: 'sm', action: 'coordination-leave', data: { message: message.id, item: message.from } })}</div>` : '';
  return `<li class="project-message"><p class="project-message-head">${heading[message.kind](message)} <span class="meta">${timeAgo(message.createdAt)}</span></p>${words(message.text)}${answer}${standing ? `<p class="meta">${escape(standing)}</p>` : ''}${choices}</li>`;
}

const whenTheyTalk = live => live === null ? '' : live ? ' They reach each other while they work.' : ' They reach each other when a Run ends: this Ploeg does not let agents talk while they work.';
const standsFor = { answer: 'It sends an answer that is settled already.', propose: 'It shows you an answer before it is sent.' };

function switched({ on, mayEdit, introduced, live = null }) {
  if (!on) return `<p class="meta">Agents on this project do not know about each other. A coordinator tells them who works on what, passes on their messages and shares what is decided.</p>${mayEdit ? button({ label: 'Let agents work together', size: 'sm', action: 'coordination-edit' }) : ''}`;
  const state = `On until ${namedDate(`${on.until}T12:00:00`)}, switched on by ${on.person}. ${standsFor[on.mode]} ${introduced ? `${plural(introduced, 'task knows', 'tasks know')} about the others.` : 'No task needed to know about the others yet.'}${whenTheyTalk(live)}`;
  return `<p class="meta">${escape(state)}</p>${mayEdit ? `<div class="project-actions">${button({ label: 'Tell every agent', size: 'sm', action: 'coordination-tell' })}${button({ label: 'Change', size: 'sm', action: 'coordination-edit' })}${button({ label: 'Stop', size: 'sm', variant: 'danger-ghost', action: 'coordination-stop', ariaLabel: 'Stop the coordinator of this project' })}</div>` : ''}`;
}

/** The part of a project page on how its agents work together: the switch, what waits for a person and every message. Empty until it is read. */
export function coordinationSection(coordination) {
  if (!coordination) return '';
  const { messages, mayEdit, hidden, demo } = coordination;
  const open = messages.filter(message => message.state === 'proposed');
  const rest = messages.filter(message => message.state !== 'proposed');
  const list = entries => `<ul class="project-messages">${entries.map(message => row(message, mayEdit)).join('')}</ul>`;
  const [newest, older] = [rest.slice(0, 5), rest.slice(5)];
  const unseen = hidden ? `<p class="meta">${escape(plural(hidden, 'message is', 'messages are'))} about work of Teams you are not in.</p>` : '';
  return section({ id: 'project-together', title: 'Working together', count: open.length || undefined, body: `${demo ? demoNote('No agent runs in this demo, so nothing is passed on') : ''}${switched(coordination)}${open.length ? list(open) : ''}${newest.length ? list(newest) : ''}${older.length ? disclosure({ id: 'project-together-older', summary: plural(older.length, 'older message'), body: list(older), plain: true }) : ''}${unseen}` });
}

const sheet = ({ title, body, submit }) => `<header class="dialog-header sheet-header"><div class="sheet-heading"><h2 id="confirm-title">${title}</h2></div>${iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body sheet-body">${body}</div><div id="coordination-failure" role="alert"></div><footer class="dialog-footer">${button({ label: 'Cancel', action: 'close-dialog' })}${button({ label: submit, type: 'submit', variant: 'primary' })}</footer>`;
const choice = ({ value, label, hint, chosen, disabled = false }) => `<label class="project-choice"><input type="radio" name="mode" value="${value}"${chosen ? ' checked' : ''}${disabled ? ' disabled' : ''}><span>${label}<span class="field-hint">${hint}</span></span></label>`;

/** The sheet that switches the coordinator on or changes it. */
export function coordinationForm({ on, answers }) {
  const mode = on?.mode ?? 'propose';
  const finds = answers ? '' : callout({ tone: 'neutral', icon: 'info', title: 'Questions to a person stay with you', body: '<p>This Unfold has no model to look for answers. Agents still reach each other and get every decision.</p>' });
  return `<form data-form="coordination" class="sheet project-form" novalidate>${sheet({ title: 'Let agents work together', submit: on ? 'Save' : 'Switch on', body: `<p>The coordinator acts for you. It tells each agent who works on what, passes on what they ask and tell each other, and shares every decision and merged task.</p>${finds}<fieldset class="project-choices"><legend class="field-label">When an agent asks something that is settled already</legend>${choice({ value: 'propose', label: 'Show me the answer first', hint: 'The task waits until you send it.', chosen: mode === 'propose' })}${choice({ value: 'answer', label: 'Send the answer', hint: 'At most twice for one task. The answer always comes with the words it rests on.', chosen: mode === 'answer' })}</fieldset><p class="meta">It never merges, changes a task or raises a budget. A task that goes on after an answer uses its own budget. It stops by itself after 30 days.</p>` })}</form>`;
}

const named = names => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
const alsoOthers = others => others.length ? `<label class="project-choice"><input type="checkbox" name="client"><span>Also tell the agents of ${escape(named(others))}<span class="field-hint">For the same client. Agents never pass anything between projects by themselves.</span></span></label>` : '';

/** The sheet in which a person tells every agent of the project something, and when they say so the agents of the `others`: the projects of the same client. */
export function tellForm(others = []) {
  return `<form data-form="coordination-tell" class="sheet project-form" novalidate>${sheet({ title: 'Tell every agent', submit: 'Tell them', body: `<div class="field"><label class="field-label" for="coordination-text">What did you decide?</label><textarea id="coordination-text" name="text" rows="5" maxlength="${coordinationWords}" required aria-describedby="coordination-text-hint coordination-text-error"></textarea><p class="field-hint" id="coordination-text-hint">Agents at work read it within minutes. Tasks that start later get it too.</p><p class="field-error" id="coordination-text-error" data-error-for="coordination-text" role="alert" hidden></p></div>${alsoOthers(others)}` })}</form>`;
}
