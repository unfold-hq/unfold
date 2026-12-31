import { escape } from '../../core/dom.js';
import { markdown } from '../../core/markdown.js';
import { button, disclosure, note, row, stack } from '../../components/index.js';

const inFull = 360;

function briefOf({ title, brief }, asked) {
  const text = brief.trim();
  if (!text || text === title || text === asked) return '';
  const body = `<div class="prose" data-private>${markdown(text)}</div>`;
  return text.length > inFull ? disclosure({ summary: 'What the agents read', body, plain: true }) : body;
}

const answers = {
  open: ({ id, label }, leads) => [
    button({ id: `offer-${id}`, label, size: 'sm', variant: leads ? 'primary' : 'secondary', action: 'offer-yes', data: { offer: id } }),
    button({ label: 'No', size: 'sm', variant: 'ghost', action: 'offer-no', data: { offer: id } }),
  ],
  doing: ({ label }, leads) => button({ label, size: 'sm', variant: leads ? 'primary' : 'secondary', busy: true }),
};

const outcomes = {
  done: ({ said, workItemId }) => ({ icon: 'check', textHtml: `${escape(said)}${workItemId ? ` <a href="#work/${escape(workItemId)}">Open it</a>` : ''}` }),
  left: ({ said }) => ({ icon: 'minus', text: said || 'You said no.' }),
  failed: ({ said }) => ({ icon: 'alert', tone: 'danger', text: said || 'This did not happen.' }),
};

/** Whether an offer waits for an answer. */
export const isOpen = part => part.kind === 'offer' && part.state === 'open';

/**
 * One thing Unfold put ready, as a row: what it is, what happens on a yes and the answer it waits for, or how it went.
 * `asked` is what the person wrote, so that a brief that only repeats it is left out, and `leads` draws the yes as the
 * button of the page.
 */
export function offerRow(offer, { asked = '', leads = false } = {}) {
  const { id, title, facts, text, state } = offer;
  const waits = state === 'open' || state === 'doing';
  const words = title ? { title, titleData: { private: true } } : { titleHtml: `<span data-private>${escape(text)}</span>` };
  if (!waits) return row({ id: `card-${id}`, ...words, ...outcomes[state](offer) });
  return row({
    id: `card-${id}`, ...words, icon: 'proposed', text: title ? facts : '', controls: answers[state](offer, leads),
    extra: stack([
      briefOf(offer, asked), note({ text: offer.said }),
      title && text && state === 'open' ? disclosure({ summary: 'Exactly what happens', body: `<p data-private>${escape(text)}</p>`, plain: true }) : '',
    ], { gap: 'xs' }),
  });
}
