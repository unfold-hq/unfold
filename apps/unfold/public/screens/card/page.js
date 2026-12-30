import { escape } from '../../core/dom.js';
import { callout, emptyState, page, skeleton } from '../../core/ui.js';

/**
 * The card of one Work Item on a page of its own.
 * @param {{ id: string, data: object|null, loading: boolean, error: { code?: string, message?: string }|null }} view
 */
export function cardPage({ id, data, loading, error }) {
  if (data) return page([`<div class="card-page-wrap"><section class="card-page" id="card-page" aria-label="${escape(`Card of Work Item ${id}`)}"><unfold-card class="card-page-card" data-work-item="${escape(id)}"></unfold-card></section></div>`]);
  if (loading) return page([skeleton({ rows: 5, variant: 'text' })]);
  if (error?.code === 'cards_facts_unavailable') return page([emptyState({ icon: 'cards', title: 'No card for this Work Item', body: escape(error.message || 'Ploeg sends no delivery facts, so Unfold cannot assemble its card.') })]);
  return page([callout({ tone: 'danger', title: 'Could not read this card', body: escape(error?.message || 'The workbench did not answer.') })]);
}
