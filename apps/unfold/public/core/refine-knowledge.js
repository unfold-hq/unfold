import { escape, safeUrl } from './dom.js';
import { date, listed, plural } from './format.js';
import { badge, button, callout, disclosure, skeleton } from './ui.js';

/** What the page knows about the knowledge source before anybody looked in it. */
export const noKnowledge = () => ({ source: null, clients: null, client: '', query: '', items: [], picked: new Set(), busy: '', error: '' });

const kindOf = kind => { const words = kind.replaceAll('_', ' '); return words.charAt(0).toUpperCase() + words.slice(1); };
/** How long the text of a file from the knowledge source stays. */
export const keptUntil = ({ until, ended }) => ended ? `Text removed on ${date(until)}` : `Here until ${date(until)}`;
/** The link to where a file of the material stands in the knowledge source, or only the name of the source when it gave no address. */
export function sourceLine(source) {
  if (!source) return '';
  const url = safeUrl(source.url);
  const about = [kindOf(source.kind), source.at && date(source.at), source.clientName].filter(Boolean).map(escape).join(' · ');
  return `<p class="meta refine-known-from">${url ? `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">Open it where it came from<span class="sr-only"> (opens in a new tab)</span></a> · ` : ''}${about} · ${escape(source.name)}${source.until ? ` · ${keptUntil(source)}` : ''}${source.partial ? ' · Only the first part of a long text was taken' : ''}</p>`;
}

function itemRow(item, { picked, busy }) {
  const url = safeUrl(item.url);
  return `<li class="refine-known"><label class="refine-check"><input type="checkbox" data-knowledge-item value="${escape(item.id)}"${picked.has(item.id) ? ' checked' : ''}${item.taken || busy ? ' disabled' : ''}><span><strong>${escape(item.title)}</strong> <span class="meta">${[kindOf(item.kind), item.at && date(item.at)].filter(Boolean).map(escape).join(' · ')}</span></span></label><p>${escape(item.text)}</p>${item.taken ? badge({ tone: 'success', label: 'In the material' }) : ''}${url ? `<a class="refine-known-link" href="${escape(url)}" target="_blank" rel="noopener noreferrer">See the source<span class="sr-only"> of ${escape(item.title)} (opens in a new tab)</span></a>` : ''}</li>`;
}

function found({ clients, client, query, items, picked, busy, source }) {
  const chooser = `<div class="field"><label class="field-label" for="knowledge-client">Client</label><select id="knowledge-client" data-knowledge-client${busy ? ' disabled' : ''}><option value="">Choose a client</option>${clients.map(entry => `<option value="${escape(entry.id)}"${entry.id === client ? ' selected' : ''}>${escape(entry.name)}</option>`).join('')}</select></div>`;
  if (!clients.length) return `<p>You see no clients in ${escape(source.name)}. Ask whoever runs it for access.</p>`;
  if (!client) return `${chooser}${busy ? skeleton({ rows: 2 }) : ''}`;
  const search = `<form data-form="knowledge-search" class="refine-known-search"><div class="field"><label class="field-label" for="knowledge-query">Look for something else</label><input id="knowledge-query" name="query" maxlength="1000" value="${escape(query)}" placeholder="invoices, rights, planning"></div>${button({ label: 'Search', type: 'submit', icon: 'search', disabled: Boolean(busy) })}</form>`;
  const chosen = items.filter(item => picked.has(item.id) && !item.taken).length;
  const list = busy === 'look' ? skeleton({ rows: 3 }) : !items.length ? `<p>${query ? 'Nothing was found for these words.' : 'No decisions or agreements with this client are known. Search for something else.'}</p>` : `<ul class="refine-knowns" data-private>${items.map(item => itemRow(item, { picked, busy })).join('')}</ul><div class="refine-next">${button({ label: busy === 'take' ? 'Adding…' : chosen ? `Add ${plural(chosen, 'item')}` : 'Choose what goes along', variant: 'primary', action: 'knowledge-take', disabled: !chosen || Boolean(busy) })}<p class="meta">Everyone who may open this prototype can read what you add. The text goes after ${plural(source.keepDays, 'day')}; the stories stay. Each item makes reading take a little longer.</p></div>`;
  return `${chooser}${search}${list}`;
}

/** Looking in the knowledge source from the Material step: choosing the client, and what goes along. Nothing without a source. */
export function knowledgeSection({ knowledge, open, refinement, readers }) {
  const { source, clients, busy, error } = knowledge;
  if (!source || refinement.work) return '';
  const may = readers.length > source.readers.length ? `<p class="meta">Only ${escape(listed(source.readers))} may read what comes from here.</p>` : '';
  const trouble = error ? callout({ tone: 'attention', title: `Could not look in ${source.name}`, body: `<p>${escape(error)}</p>`, actions: button({ label: 'Try again', size: 'sm', action: 'knowledge-look' }) }) : '';
  const body = !source.signedIn
    ? `<p>Here you take along what was decided and agreed with the client. ${escape(source.name)} has to know who you are: sign out, then sign in with single sign-on.</p>`
    : `${trouble}${clients ? found(knowledge) : error ? '' : busy ? skeleton({ rows: 3 }) : `<p>Look up what was decided and agreed with the client, and choose what goes along. You see only the clients you may see there, and each item keeps the link to where it came from.</p><div>${button({ label: 'Look it up', icon: 'search', action: 'knowledge-look' })}</div>`}${may}`;
  return disclosure({ id: 'refine-knowledge', open: open.has('refine-knowledge'), summary: `From ${source.name}`, body: `<div class="refine-note refine-knowledge">${body}</div>` });
}
