import { escape, safeUrl } from './dom.js';
import { icon } from './icons.js';
import { listed, plural } from './format.js';
import { markdown } from './markdown.js';
import { badge, button, callout, disclosure, emptyState, skeleton } from './ui.js';
import { buildOrdered, directWaits, titled } from './refine-scope.js';
import { restsOnKnowledge, ticketText, ticketTitle } from './refine-text.js';

const article = word => (/^[aeiou]/i.test(word) ? 'an' : 'a');
const select = ({ id, label, hint = '', required = false, options, value, data }) => `<div class="field"><label class="field-label" for="${id}">${escape(label)}${required ? ' <span class="meta">required</span>' : ''}</label><select id="${id}" ${data}>${options.map(option => `<option value="${escape(option.id)}"${option.id === value ? ' selected' : ''}>${escape(option.name)}</option>`).join('')}</select>${hint ? `<p class="field-hint">${escape(hint)}</p>` : ''}</div>`;

/** What people call the project that takes the tickets, such as a List. */
export const placeWord = provider => provider?.levels.at(-1)?.label ?? 'List';
/** The approved Stories in the order they can be built. */
export const approvedInOrder = refinement => buildOrdered(refinement.epics.flatMap(epic => refinement.stories.filter(story => story.epicId === epic.id && story.state === 'approved')));
const ticketsOf = refinement => new Map((refinement.board?.tickets ?? []).filter(ticket => ticket.id).map(ticket => [ticket.storyId, ticket]));
/** The ids of the chosen Stories that have no ticket yet, in build order. */
export function toMake(refinement, off) { const made = ticketsOf(refinement); return approvedInOrder(refinement).filter(story => !made.has(story.id) && !off.has(story.id)).map(story => story.id); }
/** Whether titles read better with their Epic in front: not when most of them name their part already. */
export const epicHelps = refinement => { const stories = approvedInOrder(refinement); return stories.filter(story => /^.{2,40}: /.test(story.title)).length * 2 < stories.length; };

/** The link to the ticket of a Story, marked when the Story changed after the ticket was made. */
export function ticketFlag(refinement, story) {
  const ticket = ticketsOf(refinement).get(story.id);
  if (!ticket) return '';
  return badge({ tone: ticket.version === story.version ? 'live' : 'attention', label: ticket.version === story.version ? 'Has a ticket' : 'Changed since its ticket' });
}
/** The button that opens the ticket of a Story. */
export function ticketButton(refinement, story) {
  const url = safeUrl(ticketsOf(refinement).get(story.id)?.url);
  return url ? button({ label: 'Open the ticket', size: 'sm', href: url, external: true }) : '';
}

function picker({ provider, steps }) {
  const fields = steps.map((step, index) => {
    const kinds = [...new Set((step.entries ?? []).map(entry => entry.kind))];
    const labels = kinds.map(kind => provider.levels.find(level => level.kind === kind)?.label ?? kind);
    const label = labels.join(' or ') || 'Next';
    if (step.error) return callout({ tone: 'danger', title: 'Could not read this', body: `<p>${escape(step.error)}</p>`, actions: button({ label: 'Try again', size: 'sm', action: 'tickets-again', data: { index } }) });
    if (!step.entries) return `<div aria-busy="true">${skeleton({ rows: 1 })}</div>`;
    if (!step.entries.length) return `<p class="meta">There is nothing here that your account can see. Choose another one.</p>`;
    const options = kinds.flatMap((kind, at) => step.entries.filter(entry => entry.kind === kind).map(entry => ({ id: `${entry.kind}:${entry.id}`, name: kinds.length > 1 ? `${labels[at]}: ${entry.name}` : entry.name })));
    return select({ id: `tickets-step-${index}`, label, value: step.picked, data: `data-tickets-step="${index}"`, options: [{ id: '', name: `Choose ${article(label)} ${label}` }, ...options] });
  }).join('');
  return `<section class="refine-ticket-part"><h2>Where should they go?</h2><p class="meta">You see what your own ${escape(provider.label)} account sees${provider.login ? `, ${escape(provider.login)}` : ''}. The tickets are made in your name.</p><div class="setup-pickers">${fields}</div></section>`;
}

function fieldChoice(field, values) {
  const empty = { id: '', name: field.required ? 'Choose a value' : 'Leave empty' };
  return select({ id: `tickets-field-${field.id.replace(/[^a-zA-Z0-9-]/g, '-')}`, label: field.name, required: field.required, value: values[field.id] ?? '', data: `data-tickets-field="${escape(field.id)}"`, options: [empty, ...(field.kind === 'number' ? [{ id: 'order', name: 'Its place in the build order' }] : field.options)] });
}

function sameForAll({ shape, type, values, epicInTitle, open, unfolded }) {
  const first = shape.fields.filter(field => field.required || unfolded.has(field.id));
  const rest = shape.fields.filter(field => !first.includes(field));
  const types = shape.types.length ? select({ id: 'tickets-type', label: 'Type of ticket', value: type, data: 'data-tickets-type', options: [{ id: '', name: 'Task' }, ...shape.types.filter(entry => entry.name !== 'Task')] }) : '';
  const elsewhere = shape.elsewhere.length ? `<p class="meta">Also required there, and for you to fill in afterwards: ${escape(listed(shape.elsewhere))}.</p>` : '';
  return `<section class="refine-ticket-part"><h2>The same on every ticket</h2>${types || first.length ? `<div class="setup-pickers">${types}${first.map(field => fieldChoice(field, values)).join('')}</div>` : ''}${rest.length ? disclosure({ id: 'tickets-fields', open: open.has('tickets-fields'), summary: `${plural(rest.length, 'other field')} of this List`, body: `<div class="setup-pickers">${rest.map(field => fieldChoice(field, values)).join('')}</div>` }) : ''}${elsewhere}<label class="refine-check"><input type="checkbox" data-tickets-epic${epicInTitle ? ' checked' : ''}><span>Put the epic in front of each title</span></label><p class="meta">Each ticket starts ${shape.status ? `as “${escape(shape.status)}”` : 'in the first status'} and nobody is assigned.</p></section>`;
}

function storyRow(story, { order, waits, made, off, hours, epicInTitle, epics, busy }) {
  const ticket = made.get(story.id);
  const along = waits.get(story.id) ?? [];
  const behind = order.filter(other => story.dependsOn.includes(other.id) && !made.has(other.id) && off.has(other.id));
  const url = safeUrl(ticket?.url);
  const title = ticket ? ticket.title : ticketTitle(story, epicInTitle ? epics.get(story.epicId) ?? '' : '');
  const facts = [hours[story.id] ? `${hours[story.id]} hours` : '', along.length ? `Waits on ${listed(along.map(id => `${order.findIndex(other => other.id === id) + 1}`))}` : '', ticket && ticket.version !== story.version ? 'The story changed after its ticket was made' : ''].filter(Boolean).join(' · ');
  const name = url ? `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(title)}<span class="sr-only"> (opens in a new tab)</span></a>` : escape(title);
  const mark = ticket ? `<span class="refine-ticket-made">${icon('check-circle')}<span class="sr-only">Made</span></span>` : `<input type="checkbox" id="ticket-${story.id}" data-tickets-story="${story.id}"${off.has(story.id) ? '' : ' checked'}${busy ? ' disabled' : ''}>`;
  return `<li>${mark}<span class="refine-ticket-place">${order.indexOf(story) + 1}</span><span class="refine-ticket-name">${ticket ? name : `<label for="ticket-${story.id}">${name}</label>`}${facts ? `<span class="meta">${escape(facts)}</span>` : ''}${!ticket && !off.has(story.id) && behind.length ? `<span class="meta refine-ticket-behind">Waits on ${escape(listed(behind.map(other => `“${other.title}”`)))}, which gets no ticket now</span>` : ''}</span></li>`;
}

/** The preview of the tickets and the button that makes them; with the tickets that already stand there. */
export function ticketsPage({ refinement: numbered, mayEdit, tickets, open }) {
  const refinement = titled(numbered);
  const order = approvedInOrder(refinement);
  if (!mayEdit) return emptyState({ icon: 'list', title: 'Only people who change this can put it on a board', body: '<p>You can read the stories in the step before.</p>' });
  if (!order.length) return emptyState({ icon: 'list', title: 'No approved stories yet', body: '<p>Approve the stories you want on your board first.</p>', actions: button({ label: 'Go to the stories', href: `#refine/${refinement.id}/stories`, variant: 'primary' }) });
  if (tickets.error) return callout({ tone: 'danger', title: 'Could not load this', body: `<p>${escape(tickets.error)}</p>`, actions: button({ label: 'Try again', size: 'sm', action: 'tickets-reload' }) });
  if (!tickets.providers) return skeleton({ rows: 4 });
  const provider = tickets.providers.find(entry => entry.provider === tickets.provider) ?? tickets.providers[0];
  if (!provider) return emptyState({ icon: 'link', title: 'No tracker here takes tickets', body: '<p>An administrator can connect ClickUp. Until then you can download the stories and import that file.</p>', actions: button({ label: 'Download the stories', icon: 'download', action: 'refine-export' }) });
  const made = ticketsOf(refinement);
  if (!provider.linked) return callout({ tone: 'attention', icon: 'link', title: `Link your ${escape(provider.label)} account first`, body: `<p>Unfold makes the tickets with your own account, so it reaches only the ${escape(placeWord(provider))}s you can open yourself.</p>`, actions: button({ label: `Link ${provider.label}`, icon: 'link', action: 'tickets-link', data: { provider: provider.provider }, variant: 'primary', size: 'sm' }) });
  if (!tickets.project) return `<div class="refine-tickets">${picker({ provider, steps: tickets.steps })}</div>`;
  if (!tickets.shape) return skeleton({ rows: 4 });
  const { shape, off, hours, busy, failure, epicInTitle } = tickets;
  const epics = new Map(refinement.epics.map(epic => [epic.id, epic.title]));
  const left = toMake(refinement, off);
  const waits = directWaits(order.filter(story => made.has(story.id) || !off.has(story.id)));
  const { total, ready, doing } = left.length || !tickets.links?.of ? { total: tickets.of, ready: tickets.of - left.length, doing: 'Making tickets' } : { total: tickets.links.of, ready: tickets.links.set, doing: 'Setting what waits on what' };
  const place = `<p class="refine-ticket-where"><strong>${escape(shape.name)}</strong>${shape.path.length ? ` <span class="meta">${escape(shape.path.join(' › '))}</span>` : ''}${busy ? '' : button({ label: `Choose another ${placeWord(provider)}`, size: 'sm', variant: 'ghost', action: 'tickets-elsewhere' })}</p>`;
  const former = refinement.board?.former?.length ? callout({ tone: 'attention', title: `${plural(refinement.board.former.length, 'ticket')} from an earlier reading already ${refinement.board.former.length === 1 ? 'stands' : 'stand'} on the board`, body: '<p>The stories were made again after that. Look there first, so that the same work does not stand on it twice.</p>' }) : '';
  const failed = failure ? callout({ tone: 'danger', title: 'It stopped halfway', body: `<p>${escape(failure)}</p><p>What is made stays. Press the button again to go on with the rest.</p>` }) : '';
  const done = made.size && !left.length && !busy && !failure && !tickets.unlinked ? callout({ tone: 'success', title: `${plural(made.size, 'ticket stands', 'tickets stand')} in ${provider.label}`, body: '<p>A story never gets a second ticket. What changes here afterwards is marked on the story, and the ticket stays as it is.</p>' }) : '';
  const noHours = left.filter(id => !hours[id]).length;
  const hoursNote = noHours ? `<p class="meta">${noHours === left.length ? 'There is no estimate yet, so the tickets get no hours.' : `${plural(noHours, 'ticket gets', 'tickets get')} no hours.`} <a href="#refine/${refinement.id}/estimate">Go to the estimate</a></p>` : '';
  const known = order.filter(story => left.includes(story.id) && restsOnKnowledge(refinement, story));
  const sources = [...new Set((refinement.materials ?? []).flatMap(({ source }) => source ? [source.name] : []))];
  const knownNote = known.length && !busy ? callout({ tone: 'attention', title: `${plural(known.length, 'story rests', 'stories rest')} on ${listed(sources)}`, body: `<p>Titles and quotes from there stay in Unfold. The text of the story itself goes along, so read it first: everyone on the board can see it.</p><ul>${known.map(story => `<li><a href="#refine/${refinement.id}/stories/${escape(story.id)}">${escape(story.title)}</a></li>`).join('')}</ul>` }) : '';
  const example = left.length ? order.find(story => story.id === left[0]) : null;
  const shown = example ? disclosure({ id: 'tickets-example', open: open.has('tickets-example'), summary: 'What the first ticket says', body: `<div class="refine-ticket-text" data-private lang="${escape(refinement.language)}">${markdown(ticketText(refinement, example, `${globalThis.location?.origin ?? ''}/#refine/${refinement.id}/stories/${example.id}`))}</div>` }) : '';
  const rows = `<section class="refine-ticket-part"><h2>${made.size ? 'Tickets' : plural(left.length, 'ticket')}</h2><ol class="refine-ticket-list" data-private lang="${escape(refinement.language)}">${order.map(story => storyRow(story, { order, waits, made, off, hours, epicInTitle, epics, busy })).join('')}</ol>${shown}</section>`;
  const working = busy ? `<div class="refine-work refine-ticket-busy" role="status"><span class="refine-pulse" aria-hidden="true"></span><div class="refine-work-text"><p class="refine-work-title">${tickets.waiting ? `${escape(provider.label)} asks to wait a moment. Unfold goes on by itself` : `${doing} · ${ready} of ${total}`}</p><progress max="${Math.max(1, total)}" value="${ready}"></progress></div></div>` : '';
  const missing = shape.fields.find(field => field.required && !tickets.values[field.id]);
  const go = busy || !(left.length || tickets.unlinked) ? '' : `<div class="refine-ticket-go">${button({ label: left.length ? `Make ${plural(left.length, 'ticket')} in ${shape.name}` : 'Set what waits on what', variant: 'primary', icon: 'check', action: 'tickets-make', disabled: Boolean(missing) })}${missing ? `<p class="meta">Choose a value for ${escape(missing.name)} first.</p>` : ''}${hoursNote}</div>`;
  const forget = made.size && !busy ? `<p class="meta">Did you remove the tickets there? ${button({ label: 'Start over', size: 'xs', variant: 'ghost', action: 'tickets-forget' })}</p>` : '';
  return `<div class="refine-tickets">${place}${former}${done}${left.length && !busy ? sameForAll({ ...tickets, open }) : ''}${failed}${working}${knownNote}${go}${rows}${forget}</div>`;
}
