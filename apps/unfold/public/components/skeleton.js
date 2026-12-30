/**
 * Placeholder blocks while data loads. Hidden from assistive technology except one "Loading…" text; the caller
 * sets `aria-busy="true"` on the region it fills.
 * @param {object} [options]
 * @param {number} [options.rows] 1 to 20; defaults to 3.
 * @param {'list'|'text'|'table'|'cards'} [options.variant] Defaults to `list`.
 * @returns {string}
 */
export function skeleton({ rows = 3, variant = 'list' } = {}) {
  const total = Math.min(20, Math.max(1, Math.floor(Number(rows)) || 1));
  const kind = ['list', 'text', 'table', 'cards'].includes(variant) ? variant : 'list';
  const one = {
    list: '<div class="skeleton-row"><span class="skeleton circle"></span><span class="skeleton-lines"><span class="skeleton title"></span><span class="skeleton text"></span></span><span class="skeleton pill"></span></div>',
    text: '<span class="skeleton text"></span>',
    table: '<div class="skeleton-row"><span class="skeleton text"></span><span class="skeleton text"></span><span class="skeleton text"></span></div>',
    cards: '<span class="skeleton block"></span>',
  }[kind];
  return `<div class="skeleton-wrap"><span class="sr-only">Loading…</span><div class="skeleton-group" data-variant="${kind}" aria-hidden="true">${kind === 'text' ? '<span class="skeleton title"></span>' : ''}${one.repeat(total)}</div></div>`;
}
