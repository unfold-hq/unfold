import { api } from '../core/api.js';
import { announce, notify } from '../core/dom.js';
import { plural } from '../core/format.js';
import { noKnowledge } from '../core/refine-knowledge.js';
import { rememberReturnHash } from './login.js';

const openKey = 'unfold.refine-knowledge';
const mostItems = 20;
const relinks = ['link_rejected', 'knowledge_unlinked'];

/** What a person does with the knowledge source on the Material step. `page` holds the state under `knowledge`, `show` draws the step, `take` shows the Refinement after something was added. */
export function knowledgeStep({ page, path, visible, show, take }) {
  const post = (rest, body) => api(path(page.id, rest), { method: 'POST', body: JSON.stringify(body) });

  async function during(busy, work) {
    const { id } = page;
    Object.assign(page.knowledge, { busy, error: '', relink: false });
    show();
    try { await work(() => visible(id)); }
    catch (error) { if (error.status !== 401 && visible(id)) Object.assign(page.knowledge, { error: error.message, relink: relinks.includes(error.code) }); }
    if (!visible(id)) return;
    page.knowledge.busy = '';
    show();
  }

  const look = ({ client = page.knowledge.client, query = '' } = {}) => during('look', async here => {
    const found = await post('/knowledge/look', { client, query });
    if (!here()) return;
    const fresh = query ? [] : found.items.filter(item => !item.taken).slice(0, mostItems).map(item => item.id);
    Object.assign(page.knowledge, found, { query, picked: new Set(fresh) });
    if (found.client) announce(`${plural(found.items.length, 'item')} found.`);
  });

  const add = () => during('take', async here => {
    const { client, items, picked } = page.knowledge;
    const chosen = items.filter(item => picked.has(item.id) && !item.taken).map(item => item.id);
    const { refinement } = await post('/knowledge', { client, items: chosen });
    if (!here()) return;
    page.knowledge.items = items.map(item => picked.has(item.id) ? { ...item, taken: true } : item);
    page.knowledge.picked = new Set();
    page.open.add('refine-context');
    take(refinement);
    notify(`${plural(chosen.length, 'item')} added to the material.`);
  });

  async function link() {
    const { url } = await api(`/api/links/${encodeURIComponent(page.knowledge.source.provider)}`, { method: 'POST', body: '{}' });
    rememberReturnHash();
    try { sessionStorage.setItem(openKey, page.id); } catch {}
    globalThis.location.assign(url);
  }

  function pick(input) {
    page.knowledge.picked[input.checked ? 'add' : 'delete'](input.value);
    show();
    document.querySelector(`[data-knowledge-item][value="${CSS.escape(input.value)}"]`)?.focus({ preventScroll: true });
  }

  return {
    /** Finds out whether there is a source and whether this person linked their account. */
    async open() {
      const { id } = page;
      if (page.knowledge.source || !page.mayEdit) return;
      const answer = await api(path(id, '/knowledge')).catch(() => null);
      if (!answer?.source || !visible(id)) return;
      page.knowledge = { ...noKnowledge(), source: answer.source };
      try { if (sessionStorage.getItem(openKey) === id) page.open.add('refine-knowledge'); sessionStorage.removeItem(openKey); } catch {}
      show();
    },
    actions: { 'knowledge-look': () => look(), 'knowledge-take': add, 'knowledge-link': link },
    changes: { '[data-knowledge-client]': input => { if (input.value) void look({ client: input.value }); }, '[data-knowledge-item]': pick },
    forms: { 'knowledge-search': data => look({ query: String(data.query).trim() }) },
  };
}
