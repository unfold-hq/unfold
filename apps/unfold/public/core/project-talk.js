import { escape, safeUrl } from './dom.js';
import { markdown } from './markdown.js';
import { plural } from './format.js';
import { agentName } from './agents.js';
import { workItemState } from './states.js';
import { projectWork, waitsForPerson } from './project-work.js';
import { dictationMarkup } from './dictation.js';
import { button, callout, disclosure, iconButton, stateBadge, timeAgo } from './ui.js';
import { icon } from './icons.js';
import { contextSize } from '../screens/work/dialogs.js';

/** The longest message the conversation takes, and the longest note. */
export const talkLimits = Object.freeze({ message: 4000, note: 500 });
const briefInFull = 360;

const workLink = (id, title) => `<a href="#work/${escape(id)}">${escape(title)}</a>`;

function briefOf({ title, brief }, asked) {
  const text = brief.trim();
  if (!text || text === title || text === asked) return '';
  const body = `<div class="prose talk-brief" data-private>${markdown(text)}</div>`;
  return text.length > briefInFull ? disclosure({ summary: 'What the agents read', body, plain: true }) : body;
}

const offerStates = {
  open: ({ id, label, said }) => `${said ? `<p class="meta">${escape(said)}</p>` : ''}<div class="talk-offer-actions">${button({ id: `offer-${id}`, label, size: 'sm', variant: 'primary', action: 'offer-yes', data: { offer: id } })}${button({ label: 'No', size: 'sm', variant: 'ghost', action: 'offer-no', data: { offer: id } })}</div>`,
  doing: ({ label }) => `<div class="talk-offer-actions">${button({ label, size: 'sm', variant: 'primary', busy: true })}</div>`,
  done: ({ said, workItemId }) => `<p class="talk-outcome" data-tone="success">${icon('check')}<span>${escape(said)}${workItemId ? ` <a href="#work/${escape(workItemId)}">Open it</a>` : ''}</span></p>`,
  left: ({ said }) => `<p class="talk-outcome">${escape(said || 'You said no.')}</p>`,
  failed: ({ said }) => `<p class="talk-outcome" data-tone="danger">${icon('alert')}<span>${escape(said || 'This did not happen.')}</span></p>`,
};

function offerCard(offer, turn) {
  const { id, title, facts, text, state } = offer;
  const heading = title ? `<h3 class="talk-offer-title" data-private>${escape(title)}</h3>` : '';
  const closed = state === 'left' || (state === 'done' && title);
  const says = title ? `${facts ? `<p class="meta">${escape(facts)}</p>` : ''}${text && state === 'open' ? disclosure({ summary: 'Exactly what happens', body: `<p class="meta" data-private>${escape(text)}</p>`, plain: true }) : ''}` : `<p data-private>${escape(text)}</p>`;
  return `<div class="card talk-offer" id="card-${escape(id)}" data-state="${escape(state)}">${heading}${closed ? '' : briefOf(offer, turn.text)}${closed && title ? '' : says}${offerStates[state](offer)}</div>`;
}

function newsRow({ workItemId, title, state, waitsFor }) {
  return `<div class="talk-news">${stateBadge(workItemState(state))}<div><p>${workLink(workItemId, title)}</p>${waitsFor ? `<p class="meta" data-private>${escape(waitsFor)}</p>` : ''}</div></div>`;
}

const parts = {
  said: ({ text }) => `<div class="prose" data-private>${markdown(text)}</div>`,
  offer: offerCard,
  news: newsRow,
  problem: ({ text }, turn) => callout({ tone: 'attention', body: `<p>${escape(text)}</p>`, actions: turn.text && !turn.parts.some(part => part.kind === 'offer') ? button({ label: 'Fill it in yourself', size: 'sm', action: 'talk-form', data: { turn: turn.id } }) : '' }),
};

function startAll({ id, parts: shown }) {
  const open = shown.filter(part => part.kind === 'offer' && part.state === 'open' && part.title);
  return open.length > 1 ? button({ label: `Start all ${open.length}`, size: 'sm', action: 'offer-all', data: { turn: id } }) : '';
}

function turnRow(turn, model) {
  const asked = turn.text ? `<div class="talk-asked" data-private title="${escape(turn.at)}">${escape(turn.text)}</div>` : '';
  const answer = turn.parts.map(part => parts[part.kind](part, turn, model)).join('');
  const now = turn.state === 'active' ? `<p class="talk-now" role="status"><span class="live-dot" aria-hidden="true"></span> ${escape(turn.doing || 'Thinking')}…</p>` : turn.state === 'cancelled' ? '<p class="meta">You stopped this answer.</p>' : '';
  return `<li class="talk-turn" id="turn-${escape(turn.id)}">${asked}${answer || now ? `<div class="talk-answer">${answer}${startAll(turn)}${now}</div>` : ''}</li>`;
}

const beginning = mayTalk => `<div class="talk-start"><h2>What should change?</h2><p>${mayTalk ? 'Say it in your own words. Unfold turns it into pieces of work, and each one becomes a pull request. You hear it here when one needs you.' : 'Operators start work here. You see how it stands beside this.'}</p></div>`;

/** Everything said in the conversation, oldest first. */
export function talkTurns(model) {
  const { conversation } = model;
  if (!conversation) return '';
  if (!conversation.turns.length) return beginning(conversation.mayTalk);
  return `${conversation.older ? '<p class="meta talk-older">Older messages are left out.</p>' : ''}<ol class="talk-turns">${conversation.turns.map(turn => turnRow(turn, model)).join('')}</ol>`;
}

/** The buttons of the message field: send, or stop while an answer is on its way. */
export function talkButtons({ conversation }) {
  const form = iconButton({ icon: 'plus', label: 'Start with a form: files, another agent', action: 'talk-form' });
  return `${form}${conversation?.answering ? button({ label: 'Stop', icon: 'stop', size: 'sm', action: 'talk-stop' }) : button({ label: 'Send', icon: 'send', size: 'sm', variant: 'primary', type: 'submit', id: 'talk-send' })}`;
}

function composer(model) {
  return `<form data-form="talk" class="talk-composer"><label class="sr-only" for="talk-text">Your message</label><textarea id="talk-text" name="text" rows="2" maxlength="${talkLimits.message}" placeholder="What should change, or what do you want to know?" enterkeyhint="send">${escape(model.draft ?? '')}</textarea><div class="talk-composer-row">${dictationMarkup('talk-text', model.dictation)}<div class="talk-buttons" id="talk-buttons">${talkButtons(model)}</div></div></form>`;
}

function workRow({ id, title, state, waitsFor, pullRequestUrl, repository, agent, list, startedAt, startedBy }, namesRepository) {
  const url = safeUrl(pullRequestUrl);
  const from = list ? `From ${list}` : startedBy;
  const facts = [escape(from), timeAgo(startedAt), agent ? escape(agentName(agent)) : '', namesRepository ? escape(repository) : '', url ? `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">Pull request</a>` : ''].filter(Boolean).join(' · ');
  return `<li class="talk-work-row">${workLink(id, title)}${waitsFor ? `<span class="talk-waits" data-private>${escape(waitsFor)}</span>` : ''}<span class="meta">${waitsForPerson(state) || state === 'done' ? '' : `${escape(workItemState(state).label)} · `}${facts}</span></li>`;
}

const groupSection = ({ key, title, tone }, rows) => rows.length ? `<section class="talk-group" aria-labelledby="talk-${key}"><h3 id="talk-${key}" class="talk-group-title" data-tone="${tone}">${title}<span class="num">${rows.length}</span></h3><ul class="talk-work">${rows.join('')}</ul></section>` : '';

/** How many things in a project wait for a person: work that stopped, asks or is ready for review, and answers between agents. */
export function waitsHere(work, coordination = null) {
  return work.filter(({ state }) => waitsForPerson(state)).length + (coordination?.messages.filter(message => message.state === 'proposed').length ?? 0);
}

/** All work of a project, by what it needs, with what waits for a person first. */
export function talkWork({ detail, coordination = null }) {
  const { project, work, workError, started } = detail;
  const grouped = projectWork(work);
  const answers = coordination?.messages.filter(message => message.state === 'proposed').length ?? 0;
  const between = answers ? [`<li class="talk-work-row"><a href="#projects/${escape(project.id)}/settings">${escape(plural(answers, 'answer', 'answers'))} between agents to look at</a></li>`] : [];
  const groups = grouped.map(group => groupSection(group, [...group.items.map(entry => workRow(entry, project.targets.length > 1)), ...(group.key === 'waiting' ? between : [])])).join('');
  const shown = grouped.reduce((count, { items }) => count + items.length, 0);
  const rest = started - shown;
  const nothing = workError || (started ? 'The work here is done by Teams you are not in.' : 'Nothing yet.');
  return `<div class="talk-side-head"><h2>Work</h2>${work.length ? button({ label: 'Write an update', size: 'sm', variant: 'ghost', action: 'project-update' }) : ''}</div>${groups || `<p class="meta">${escape(nothing)}</p>`}${groups && workError ? `<p class="meta">${escape(workError)}</p>` : ''}${groups && rest > 0 ? `<p class="meta">${escape(plural(rest, 'more, older', 'more, older'))} or of Teams you are not in. <a href="#work">All work</a></p>` : ''}`;
}

/** What every agent gets with its work here: the goal, the brief, the files and what people decided on the way. */
export function talkKnows({ detail }) {
  const { project, mayEdit } = detail;
  const brief = project.brief ? disclosure({ id: 'talk-brief', summary: 'Brief', body: `<div class="prose" data-private>${markdown(project.brief)}</div>`, plain: true, remembered: true }) : '';
  const files = project.files.length ? `<ul class="talk-files">${project.files.map(file => `<li>${icon('file')}<a href="/api/client-projects/${escape(project.id)}/files/${escape(file.id)}" download>${escape(file.name)}</a><span class="meta">${escape(contextSize(file.bytes))}</span></li>`).join('')}</ul>` : '';
  const notes = project.notes.length ? `<ul class="talk-notes">${project.notes.map(note => `<li><span data-private title="${escape(note.by)}">${escape(note.text)}</span>${mayEdit ? iconButton({ icon: 'x', label: `Remove: ${note.text}`, size: 'xs', action: 'note-remove', data: { note: note.id } }) : ''}</li>`).join('')}</ul>` : '';
  const none = !project.goal && !brief && !files && !notes ? '<p class="meta">Nothing yet. Say in the conversation what holds for all work here, or write a brief.</p>' : '';
  return `<div class="talk-side-head"><h2>What every agent knows</h2>${mayEdit ? button({ label: 'Edit', size: 'sm', variant: 'ghost', action: 'project-edit' }) : ''}</div>${project.goal ? `<p data-private>${escape(project.goal)}</p>` : ''}${brief}${files}${notes}${none}`;
}

/** What a narrow screen shows: the conversation, or the work with how much of it waits for a person. */
export function talkTabs({ detail, coordination, tab = 'talk' }) {
  const waits = waitsHere(detail.work, coordination);
  const pick = (id, label, count = 0) => `<button type="button" id="talk-tab-${id}" class="talk-tab" data-action="talk-tab" data-tab="${id}" aria-pressed="${tab === id}">${label}${count ? `<span class="app-count" data-tone="attention">${count}</span>` : ''}</button>`;
  return `${pick('talk', 'Conversation')}${pick('work', 'Work', waits)}`;
}

/**
 * A project as people work in it: the conversation, beside it all work by what it needs and what every agent knows.
 * On a narrow screen `tab` says which of the two shows. `next` is the card with the one setup step that is left.
 */
export function projectTalk(model) {
  const { tab = 'talk', next = '' } = model;
  return `<div class="talk" data-tab="${escape(tab)}"><div class="talk-tabs" id="talk-tabs" role="group" aria-label="Show">${talkTabs(model)}</div><section class="talk-main" aria-label="Conversation"><div id="talk-next">${next}</div><div id="talk-turns" class="talk-log" role="log" aria-live="polite">${talkTurns(model)}</div>${model.conversation?.mayTalk ? composer(model) : ''}</section><aside class="talk-side" aria-label="Work and what agents know"><section class="talk-side-part" id="talk-work">${talkWork(model)}</section><section class="talk-side-part" id="talk-knows">${talkKnows(model)}</section></aside></div>`;
}
