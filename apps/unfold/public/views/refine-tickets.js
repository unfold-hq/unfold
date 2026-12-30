import { api } from '../core/api.js';
import { $, notify } from '../core/dom.js';
import { linkOwnAccount } from '../core/own-account.js';
import { epicHelps, toMake } from '../core/refine-tickets.js';
import { confirmAction } from './dialogs.js';

const patience = 20_000;
const mostWaits = 6;
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

/** What the Tickets step holds before anything is chosen. */
export const noTickets = () => ({ providers: null, error: '', provider: '', project: '', steps: [], shape: null, type: '', values: {}, unfolded: new Set(), epicInTitle: true, off: new Set(), hours: {}, busy: false, waiting: false, failure: '', unlinked: false, of: 0, links: null });

/** The Tickets step of Refine: choosing where approved Stories go, what every ticket starts with, and making them. `page` holds the state of the whole page, `show` draws it and `take` shows a changed Refinement. */
export function ticketsStep({ page, path, visible, show, take }) {
  const mine = () => page.tickets;
  const still = (tickets, id) => page.tickets === tickets && visible(id);

  async function choose(index, parent) {
    const { id } = page, tickets = mine();
    const step = { parent, entries: null, picked: '', error: '' };
    tickets.steps = [...tickets.steps.slice(0, index), step];
    show();
    try {
      const answer = await api(`/api/task-setup/${encodeURIComponent(tickets.provider)}/scopes${parent ? `?${new URLSearchParams(parent)}` : ''}`);
      step.entries = answer.entries;
    } catch (error) { step.error = error.message; }
    if (!still(tickets, id) || tickets.steps[index] !== step) return;
    show();
    if (step.entries?.length === 1) await picked(index, `${step.entries[0].kind}:${step.entries[0].id}`);
  }

  async function picked(index, value) {
    const tickets = mine(), step = tickets.steps[index];
    step.picked = value;
    tickets.steps = tickets.steps.slice(0, index + 1);
    const entry = step.entries.find(({ kind, id }) => `${kind}:${id}` === value);
    if (!entry) { show(); return; }
    if (entry.project) { Object.assign(tickets, { project: entry.id, shape: null, type: '', values: {}, unfolded: new Set() }); await load(); return; }
    await choose(index + 1, { kind: entry.kind, id: entry.id });
  }

  async function load() {
    const { id } = page, tickets = mine();
    tickets.error = '';
    show();
    try {
      const answer = await api(path(id, `/board${tickets.project ? `?${new URLSearchParams({ provider: tickets.provider, project: tickets.project })}` : ''}`));
      if (!still(tickets, id)) return;
      const provider = tickets.provider || answer.providers[0]?.provider || '';
      Object.assign(tickets, { ...answer, provider });
      if (tickets.shape) {
        const fields = new Map(tickets.shape.fields.map(field => [field.id, field]));
        tickets.values = Object.fromEntries(Object.entries(tickets.values).filter(([field]) => fields.has(field)));
        tickets.unfolded = new Set(Object.keys(tickets.values));
      }
    } catch (error) { if (!still(tickets, id) || error.status === 401) return; tickets.error = error.message; }
    show();
    if (!tickets.error && !tickets.project && !tickets.steps.length && tickets.providers.some(entry => entry.linked)) await choose(0);
  }

  async function open() {
    const { board } = page.refinement;
    page.tickets = { ...noTickets(), epicInTitle: board?.epicInTitle ?? epicHelps(page.refinement), ...(board ? { provider: board.provider, project: board.project, type: board.type, values: { ...board.values } } : {}) };
    await load();
  }

  async function make() {
    const { id } = page, tickets = mine();
    if (tickets.busy) return;
    const stories = toMake(page.refinement, tickets.off);
    const { provider, project, type, values, epicInTitle } = tickets;
    const all = stories.length ? stories : page.refinement.board.tickets.map(ticket => ticket.storyId);
    Object.assign(tickets, { busy: true, failure: '', waiting: false, unlinked: false, of: stories.length, links: null });
    show();
    $('.refine-ticket-busy')?.scrollIntoView({ block: 'start' });
    let waits = 0;
    for (let left = 1; left;) {
      try {
        const answer = await api(path(id, '/board'), { method: 'POST', body: JSON.stringify({ provider, project, type, values, epicInTitle, stories: all }) });
        left = answer.left; waits = 0; Object.assign(tickets, { waiting: false, links: answer.links });
        if (still(tickets, id)) take(answer.refinement);
      } catch (error) {
        if (error.code === 'task_rate_limited' && waits < mostWaits) { waits += 1; tickets.waiting = true; if (still(tickets, id)) show(); await pause(patience); continue; }
        Object.assign(tickets, { failure: error.message, unlinked: true });
        break;
      }
    }
    Object.assign(tickets, { busy: false, waiting: false });
    if (!still(tickets, id)) return;
    show();
    if (!tickets.failure) notify(stories.length ? 'The tickets are made.' : 'Done.');
  }

  const forget = () => confirmAction('Start over with the tickets?', 'Unfold forgets which tickets it made, so every story can get a new one. The tickets that are still there stay there.', 'Start over', async () => {
    const { refinement } = await api(path(page.id, '/board'), { method: 'DELETE' });
    take(refinement);
    await open();
  }, { tone: 'danger' });

  return {
    open,
    actions: {
      'tickets-link': ({ dataset: { provider } }) => linkOwnAccount({ provider }),
      'tickets-reload': load,
      'tickets-again': ({ dataset: { index } }) => choose(Number(index), mine().steps[Number(index)].parent),
      'tickets-elsewhere': async () => { Object.assign(mine(), { project: '', shape: null, steps: [] }); await load(); },
      'tickets-make': make,
      'tickets-forget': forget,
    },
    changes: {
      '[data-tickets-step]': input => picked(Number(input.dataset.ticketsStep), input.value),
      '[data-tickets-type]': input => { mine().type = input.value; },
      '[data-tickets-field]': input => { mine().values[input.dataset.ticketsField] = input.value; show(); },
      '[data-tickets-epic]': input => { mine().epicInTitle = input.checked; show(); },
      '[data-tickets-story]': input => { mine().off[input.checked ? 'delete' : 'add'](input.dataset.ticketsStory); show(); },
    },
  };
}
