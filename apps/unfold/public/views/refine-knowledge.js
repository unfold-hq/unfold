import { api } from '../core/api.js';
import { announce, notify } from '../core/dom.js';
import { plural } from '../core/format.js';
import { noKnowledge } from '../core/refine-knowledge.js';

const mostItems = 20;

/** What a person does with the knowledge source on the Material step. `page` holds the state under `knowledge`, `show` draws the step, `take` shows the Refinement after something was added. */
export function knowledgeStep({ page, path, visible, show, take }) {
  const post = (rest, body) => api(path(page.id, rest), { method: 'POST', body: JSON.stringify(body) });

  async function during(busy, work) {
    const { id } = page;
    Object.assign(page.knowledge, { busy, error: '' });
    show();
    try { await work(() => visible(id)); }
    catch (error) { if (error.status !== 401 && visible(id)) page.knowledge.error = error.message; }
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

  function pick(input) {
    page.knowledge.picked[input.checked ? 'add' : 'delete'](input.value);
    show();
    document.querySelector(`[data-knowledge-item][value="${CSS.escape(input.value)}"]`)?.focus({ preventScroll: true });
  }

  return {
    /** Finds out whether there is a source and whether it can know who this person is. */
    async open() {
      const { id } = page;
      if (page.knowledge.source || !page.mayEdit) return;
      const answer = await api(path(id, '/knowledge')).catch(() => null);
      if (!answer?.source || !visible(id)) return;
      page.knowledge = { ...noKnowledge(), source: answer.source };
      show();
    },
    actions: { 'knowledge-look': () => look(), 'knowledge-take': add },
    changes: { '[data-knowledge-client]': input => { if (input.value) void look({ client: input.value }); }, '[data-knowledge-item]': pick },
    forms: { 'knowledge-search': data => look({ query: String(data.query).trim() }) },
  };
}
