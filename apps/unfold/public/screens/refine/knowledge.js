import { escape, safeUrl } from '../../core/dom.js';
import { date, listed, plural } from '../../core/format.js';
import { button, callout, field, form, note, row, rows, section, skeleton, stack } from '../../core/ui.js';

const kindOf = kind => { const words = kind.replaceAll('_', ' '); return words.charAt(0).toUpperCase() + words.slice(1); };
/** How long the text of a file from the knowledge source stays. */
export const keptUntil = ({ until, ended }) => ended ? `Text removed on ${date(until)}` : `Here until ${date(until)}`;
const outside = (url, words, about = '') => `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${words}<span class="sr-only">${about ? ` of ${escape(about)}` : ''} (opens in a new tab)</span></a>`;

/** Where a file of the material stands in the knowledge source, or only the name of the source when it gave no address. */
export function sourceLine(source) {
  if (!source) return '';
  const url = safeUrl(source.url);
  return [url ? outside(url, 'Open it where it came from') : '', ...[kindOf(source.kind), source.at && date(source.at), source.clientName, source.name, source.until && keptUntil(source), source.partial && 'Only the first part of a long text was taken'].filter(Boolean).map(escape)].filter(Boolean).join(' · ');
}

function foundItem(item, { picked, busy }) {
  const url = safeUrl(item.url);
  return row({ title: item.title, check: { id: `known-${item.id}`, value: item.id, checked: picked.has(item.id), disabled: item.taken || Boolean(busy), data: { knowledgeItem: true } }, text: item.text, meta: [escape(kindOf(item.kind)), item.at ? date(item.at) : '', item.taken ? 'In the material' : '', url ? outside(url, 'See the source', item.title) : ''] });
}

function found({ clients, client, query, items, picked, busy, source }) {
  if (!clients.length) return `<p>You see no clients in ${escape(source.name)}. Ask whoever runs it for access.</p>`;
  const chooser = field({ id: 'knowledge-client', label: 'Client', type: 'select', value: client, options: [{ value: '', label: 'Choose a client' }, ...clients.map(entry => ({ value: entry.id, label: entry.name }))], disabled: Boolean(busy), data: { knowledgeClient: true } });
  if (!client) return `${chooser}${busy ? skeleton({ rows: 2 }) : ''}`;
  const search = form({ name: 'knowledge-search', compact: true, fields: field({ id: 'knowledge-query', name: 'query', label: 'Look for something else', value: query, optional: false, maxlength: 1000, placeholder: 'invoices, rights, planning' }), actions: button({ label: 'Search', type: 'submit', icon: 'search', disabled: Boolean(busy) }) });
  if (busy === 'look') return `${chooser}${search}${skeleton({ rows: 3 })}`;
  if (!items.length) return `${chooser}${search}<p>${query ? 'Nothing was found for these words.' : 'No decisions or agreements with this client are known. Search for something else.'}</p>`;
  const chosen = items.filter(item => picked.has(item.id) && !item.taken).length;
  const take = button({ label: busy === 'take' ? 'Adding…' : chosen ? `Add ${plural(chosen, 'item')}` : 'Choose what goes along', action: 'knowledge-take', disabled: !chosen || Boolean(busy) });
  return `${chooser}${search}<div data-private>${rows(items.map(item => foundItem(item, { picked, busy })), { framed: true })}</div><div>${take}</div>${note({ text: `Everyone who may open this prototype can read what you add. The text goes after ${plural(source.keepDays, 'day')}; the stories stay. Each item makes reading take a little longer.` })}`;
}

function lookUp({ knowledge, readers }) {
  const { source, clients, busy, error } = knowledge;
  if (!source.signedIn) return `<p>Here you take along what was decided and agreed with the client. ${escape(source.name)} has to know who you are: sign out, then sign in with single sign-on.</p>`;
  const trouble = error ? callout({ tone: 'attention', title: `Could not look in ${source.name}`, body: `<p>${escape(error)}</p>`, actions: button({ label: 'Try again', size: 'sm', action: 'knowledge-look' }) }) : '';
  const start = `<p>Look up what was decided and agreed with the client, and choose what goes along. You see only the clients you may see there, and each item keeps the link to where it came from.</p><div>${button({ label: 'Look it up', icon: 'search', action: 'knowledge-look' })}</div>`;
  const may = readers.length > source.readers.length ? note({ text: `Only ${listed(source.readers)} may read what comes from here.` }) : '';
  return stack([trouble, clients ? found(knowledge) : error ? '' : busy ? skeleton({ rows: 3 }) : start, may]);
}

/** Looking in the knowledge source from the Material step: choosing the client, and what goes along. Nothing without a source. */
export function knowledgeSection(model) {
  const { knowledge, open, refinement } = model;
  if (!knowledge.source || refinement.work) return '';
  return section({ id: 'refine-knowledge', title: `From ${knowledge.source.name}`, fold: true, action: '', open: open.has('refine-knowledge'), body: lookUp(model) });
}
