import { escape, safeUrl } from '../../core/dom.js';
import { decimal, listed, plural } from '../../core/format.js';
import { markdown } from '../../core/markdown.js';
import { directWaits, titled } from '../../core/refine-scope.js';
import { restsOnKnowledge, ticketText, ticketTitle } from '../../core/refine-text.js';
import { approvedInOrder, placeWord, ticketsOf, toMake } from '../../core/refine-tickets.js';
import { button, callout, columns, disclosure, emptyState, field, page, row, rows, section, shareBar, skeleton, stack, standing, toggle } from '../../core/ui.js';
import { wordsOf } from './evidence.js';

/** Where in the tracker the tickets go, one level at a time. */
function placePicker({ provider, steps }) {
  const fields = steps.map((step, index) => {
    const kinds = [...new Set((step.entries ?? []).map(entry => entry.kind))], labels = kinds.map(kind => provider.levels.find(level => level.kind === kind)?.label ?? kind), label = labels.join(' or ') || 'Next';
    if (step.error) return callout({ tone: 'danger', title: 'Could not read this', body: `<p>${escape(step.error)}</p>`, actions: button({ label: 'Try again', size: 'sm', action: 'tickets-again', data: { index } }) });
    if (!step.entries) return `<div aria-busy="true">${skeleton({ rows: 1 })}</div>`;
    if (!step.entries.length) return '<p class="meta">There is nothing here that your account can see. Choose another one.</p>';
    const options = kinds.flatMap((kind, at) => step.entries.filter(entry => entry.kind === kind).map(entry => ({ value: `${entry.kind}:${entry.id}`, label: kinds.length > 1 ? `${labels[at]}: ${entry.name}` : entry.name })));
    return field({ id: `tickets-step-${index}`, label, type: 'select', value: step.picked, data: { ticketsStep: index }, options: [{ value: '', label: /^[aeiou]/i.test(label) ? `Choose an ${label}` : `Choose a ${label}` }, ...options] });
  });
  return section({ id: 'tickets-where', title: 'Where should they go?', description: `You see what your own ${provider.label} account sees${provider.login ? `, ${provider.login}` : ''}. The tickets are made in your name.`, body: columns(fields) });
}

const fieldId = id => `tickets-field-${id.replace(/[^a-zA-Z0-9-]/g, '-')}`;
const fieldChoice = (entry, values) => field({ id: fieldId(entry.id), label: entry.name, type: 'select', required: entry.required, value: values[entry.id] ?? '', data: { ticketsField: entry.id }, options: [{ value: '', label: entry.required ? 'Choose a value' : 'Leave empty' }, ...(entry.kind === 'number' ? [{ value: 'order', label: 'Its place in the build order' }] : entry.options.map(({ id, name }) => ({ value: id, label: name })))] });

const plainTask = /^task$/i;

/** What every ticket starts with. */
function sameForAll({ shape, type, values, epicInTitle, open, unfolded }) {
  const first = shape.fields.filter(entry => entry.required || unfolded.has(entry.id)), rest = shape.fields.filter(entry => !first.includes(entry));
  const types = shape.types.length ? [field({ id: 'tickets-type', label: 'Type of ticket', type: 'select', value: type, data: { ticketsType: true }, options: [{ value: '', label: 'Task' }, ...shape.types.filter(({ name }) => !plainTask.test(name)).map(({ id, name }) => ({ value: id, label: name }))] })] : [];
  const shown = [...types, ...first.map(entry => fieldChoice(entry, values))];
  return section({ id: 'tickets-same', title: 'The same on every ticket', description: `Each ticket starts ${shape.status ? `as “${shape.status}”` : 'in the first status'} and nobody is assigned.`, body: stack([
    shown.length ? columns(shown) : '',
    rest.length ? disclosure({ id: 'tickets-fields', plain: true, open: open.has('tickets-fields'), summary: `${plural(rest.length, 'other field')} of this List`, body: columns(rest.map(entry => fieldChoice(entry, values))) }) : '',
    toggle({ id: 'tickets-epic', label: 'Put the epic in front of each title', checked: epicInTitle, data: { ticketsEpic: true } }),
    shape.elsewhere.length ? `<p class="meta">Also required there, and for you to fill in afterwards: ${escape(listed(shape.elsewhere))}.</p>` : '',
  ]) });
}

/** One Story in the order it can be built: its ticket, or a box that says whether it gets one. */
function ticketRow(story, { order, waits, made, off, hours, epicInTitle, epics, busy, words }) {
  const ticket = made.get(story.id), along = waits.get(story.id) ?? [], url = safeUrl(ticket?.url);
  const behind = ticket || off.has(story.id) ? [] : order.filter(other => story.dependsOn.includes(other.id) && !made.has(other.id) && off.has(other.id));
  const title = `${order.indexOf(story) + 1}. ${ticket ? ticket.title : ticketTitle(story, epicInTitle ? epics.get(story.epicId) ?? '' : '')}`;
  const meta = [hours[story.id] ? `${decimal(hours[story.id], 1)} hours` : '', along.length ? `Waits on ${listed(along.map(id => `${order.findIndex(other => other.id === id) + 1}`))}` : '', behind.length ? `Waits on ${words(listed(behind.map(other => `“${other.title}”`)))}, which gets no ticket now` : '', ticket ? 'Has a ticket' : ''];
  const changed = ticket && ticket.version !== story.version;
  return row({ title, titleHtml: words(title), meta, text: changed ? 'The story changed after its ticket was made.' : '', ...(ticket ? { icon: 'check-circle', tone: 'success', href: url, external: Boolean(url) } : { check: { id: `ticket-${story.id}`, checked: !off.has(story.id), disabled: Boolean(busy), data: { ticketsStory: story.id } } }) });
}

/** What keeps a person from making tickets at all, or null. */
function blocked({ refinement, mayEdit, tickets }, order, provider) {
  if (!mayEdit) return emptyState({ icon: 'list', title: 'Only people who change this can put it on a board', body: '<p>You can read the stories in the step before.</p>' });
  if (!order.length) return emptyState({ icon: 'list', title: 'No approved stories yet', body: '<p>Approve the stories you want on your board first.</p>', actions: button({ label: 'Go to the stories', href: `#refine/${refinement.id}/stories`, variant: 'primary' }) });
  if (tickets.error) return callout({ tone: 'danger', title: 'Could not load this', body: `<p>${escape(tickets.error)}</p>`, actions: button({ label: 'Try again', size: 'sm', action: 'tickets-reload' }) });
  if (!tickets.providers) return skeleton({ rows: 4 });
  if (!provider) return emptyState({ icon: 'link', title: 'No tracker here takes tickets', body: '<p>An administrator can connect ClickUp. Until then you can download the stories and import that file.</p>', actions: button({ label: 'Download the stories', icon: 'download', action: 'refine-export' }) });
  if (!provider.linked) return standing({ id: 'tickets-link', icon: 'link', tone: 'attention', head: `Link your ${provider.label} account first`, sub: `Unfold makes the tickets with your own account, so it reaches only the ${placeWord(provider)}s you can open yourself.`, actions: button({ label: `Link ${provider.label}`, icon: 'link', action: 'tickets-link', data: { provider: provider.provider }, variant: 'primary' }) });
  if (!tickets.project) return page(placePicker({ provider, steps: tickets.steps }));
  return tickets.shape ? null : skeleton({ rows: 4 });
}

/** How many tickets there are to make and where they go, with the one button that makes them, or how far that is. */
function ticketStanding({ refinement, tickets }, { provider, left, made }) {
  const { shape, hours, busy, failure, unlinked, links, of } = tickets, place = [...shape.path, shape.name].join(' › ');
  if (busy) {
    const linking = !left.length && links?.of, total = linking ? links.of : of, ready = linking ? links.set : of - left.length;
    return `<div role="status">${standing({ id: 'tickets-busy', live: true, tone: 'live', head: tickets.waiting ? `${provider.label} asks to wait a moment` : linking ? 'Setting what waits on what' : 'Making tickets', sub: tickets.waiting ? 'Unfold goes on by itself.' : place, extra: shareBar({ label: 'Done', value: ready, max: Math.max(1, total), text: `${ready} of ${total}`, tone: 'live' }) })}</div>`;
  }
  const more = [button({ label: `Choose another ${placeWord(provider)}`, variant: 'ghost', action: 'tickets-elsewhere' }), made.size ? button({ label: 'Start over with the tickets', variant: 'ghost', action: 'tickets-forget' }) : ''];
  if (!left.length && !unlinked) return made.size ? standing({ id: 'tickets-state', icon: 'check-circle', tone: 'success', head: `${plural(made.size, 'ticket stands', 'tickets stand')} in ${provider.label}`, sub: 'A story never gets a second ticket. What changes here afterwards is marked on the story, and the ticket stays as it is.', more }) : standing({ id: 'tickets-state', icon: 'list', head: 'No story is chosen', sub: place, more });
  const missing = shape.fields.find(entry => entry.required && !tickets.values[entry.id]), noHours = left.filter(id => !hours[id]).length;
  const about = [failure ? `<strong>It stopped halfway.</strong> ${escape(failure)} What is made stays. Press the button again to go on with the rest.` : '', `They go to ${escape(place)}.`, missing ? `Choose a value for ${escape(missing.name)} first.` : '', noHours ? `${noHours === left.length ? 'There is no estimate yet, so the tickets get no hours.' : `${plural(noHours, 'ticket gets', 'tickets get')} no hours.`} <a href="#refine/${escape(refinement.id)}/estimate">Go to the estimate</a>` : ''];
  const make = button({ label: left.length ? `Make ${plural(left.length, 'ticket')}` : 'Set what waits on what', variant: 'primary', icon: 'check', action: 'tickets-make', disabled: Boolean(missing) });
  return standing({ id: 'tickets-state', icon: 'list', tone: failure ? 'danger' : undefined, head: left.length ? `${plural(left.length, 'ticket')} to make` : 'What waits on what is not set yet', subHtml: about.filter(Boolean).map(text => `<p>${text}</p>`).join(''), actions: make, more });
}

/** What somebody has to know before the text of the Stories leaves Unfold. */
function beforeMaking({ refinement, tickets }, { order, left }) {
  const { former = [] } = refinement.board ?? {}, one = former.length === 1;
  const known = tickets.busy ? [] : order.filter(story => left.includes(story.id) && restsOnKnowledge(refinement, story)), sources = [...new Set((refinement.materials ?? []).flatMap(({ source }) => source ? [source.name] : []))], words = wordsOf(refinement);
  return [
    former.length ? callout({ tone: 'attention', title: `${plural(former.length, 'ticket')} from an earlier reading already ${one ? 'stands' : 'stand'} on the board`, body: '<p>The stories were made again after that. Look there first, so that the same work does not stand on it twice.</p>' }) : '',
    known.length ? callout({ tone: 'attention', title: `${plural(known.length, 'story rests', 'stories rest')} on ${listed(sources)}`, body: `<p>Titles and quotes from there stay in Unfold. The text of the story itself goes along, so read it first: everyone on the board can see it.</p><ul>${known.map(story => `<li><a href="#refine/${escape(refinement.id)}/stories/${escape(story.id)}">${words(story.title)}</a></li>`).join('')}</ul>` }) : '',
  ];
}

/** The fifth step: the approved Stories as tickets on the client's board, to look over before they are made, and with the tickets that already stand there. */
export function ticketsPage({ refinement: numbered, mayEdit, tickets, open }) {
  const refinement = titled(numbered), model = { refinement, mayEdit, tickets }, order = approvedInOrder(refinement);
  const provider = tickets.providers?.find(entry => entry.provider === tickets.provider) ?? tickets.providers?.[0], stop = blocked(model, order, provider);
  if (stop !== null) return stop;
  const { off, hours, busy, epicInTitle } = tickets, made = ticketsOf(refinement), left = toMake(refinement, off), words = wordsOf(refinement), epics = new Map(refinement.epics.map(epic => [epic.id, epic.title]));
  const waits = directWaits(order.filter(story => made.has(story.id) || !off.has(story.id))), example = order.find(story => story.id === left[0]);
  const lines = order.map(story => ticketRow(story, { order, waits, made, off, hours, epicInTitle, epics, busy, words }));
  const says = example ? disclosure({ id: 'tickets-example', plain: true, open: open.has('tickets-example'), summary: 'What the first ticket says', body: `<div class="prose" data-private lang="${escape(refinement.language)}">${markdown(ticketText(refinement, example, `${globalThis.location?.origin ?? ''}/#refine/${refinement.id}/stories/${example.id}`))}</div>` }) : '';
  return page([
    ticketStanding(model, { provider, left, made }), ...beforeMaking(model, { order, left }),
    left.length && !busy ? sameForAll({ ...tickets, open }) : '',
    section({ id: 'tickets-list', title: 'Tickets', count: order.length, description: 'In the order they can be built.', body: `<div data-private>${rows(lines, { ordered: true, framed: true })}</div>${says}` }),
  ]);
}
