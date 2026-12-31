/**
 * Lets a person drag cards to the places that take them. A card is told apart by its `data-` attributes, which `fits`
 * and `drop` get together with the place. While a card is held, the places that take it have `data-wanted`, and the one
 * under the pointer has `data-over`. A place can lie inside another one: the innermost that takes the card gets it. Everything a drag does must also have a control somebody can press.
 * @param {{ card: string, slot: string, when: () => boolean, fits: (held: DOMStringMap, slot: HTMLElement) => boolean, drop: (held: DOMStringMap, slot: HTMLElement) => void }} options
 */
export function dragCards({ card, slot, when, fits, drop }) {
  let held = null;
  const taking = place => !place || fits(held, place) ? place ?? null : taking(place.parentElement?.closest(slot));
  const under = event => held && when() ? taking(event.target.closest?.(slot)) : null;
  const marked = name => document.querySelectorAll(`${slot}[data-${name}]`);
  const over = place => { for (const each of marked('over')) if (each !== place) each.removeAttribute('data-over'); place?.setAttribute('data-over', ''); };
  globalThis.document?.addEventListener('dragstart', event => {
    const taken = when() ? event.target.closest?.(card) : null;
    if (!taken) return;
    held = { ...taken.dataset };
    event.dataTransfer.setData('text/plain', taken.querySelector('strong').textContent);
    event.dataTransfer.effectAllowed = 'copy';
    for (const place of document.querySelectorAll(slot)) if (fits(held, place)) place.setAttribute('data-wanted', '');
  });
  globalThis.document?.addEventListener('dragover', event => {
    if (!held) return;
    const place = under(event);
    over(place);
    if (!place) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  globalThis.document?.addEventListener('drop', event => {
    const place = under(event);
    if (!place) return;
    event.preventDefault();
    drop(held, place);
  });
  globalThis.document?.addEventListener('dragend', () => {
    held = null;
    over(null);
    for (const place of marked('wanted')) place.removeAttribute('data-wanted');
  });
}
