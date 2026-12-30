import { EARLIER_MODELS, RESULTS_SHOWN, monthName, shapeOf } from '../data/model-shapes.ts';

const again = (element: Element) => {
  element.removeAttribute('data-arrived');
  element.getBoundingClientRect();
  element.setAttribute('data-arrived', '');
};

/** Lets a month pass: another model takes the one open place and the earlier one leaves its results. */
export function passMonths(months: HTMLElement): void {
  const month = months.querySelector<HTMLElement>('[data-month]');
  const shape = months.querySelector<SVGPathElement>('[data-shape]');
  const results = months.querySelector<HTMLElement>('[data-results]');
  const says = months.querySelector<HTMLElement>('[data-says]');
  const language = months.dataset['language'] ?? 'en';
  const today = new Date();
  let passed = 0;
  if (!month || !shape || !results || !says) return;
  month.textContent = monthName(today, passed, language);

  months.querySelector('[data-choice]')?.addEventListener('click', () => {
    const result = results.lastElementChild?.cloneNode(true) as Element | undefined;
    if (result) {
      result.querySelector('path')?.setAttribute('d', shapeOf(EARLIER_MODELS + passed));
      results.append(result);
      again(result);
      if (results.children.length > RESULTS_SHOWN) results.firstElementChild?.remove();
    }
    passed += 1;
    shape.setAttribute('d', shapeOf(EARLIER_MODELS + passed));
    if (shape.ownerSVGElement) again(shape.ownerSVGElement);
    month.textContent = monthName(today, passed, language);
    says.textContent = `${month.textContent}. ${says.dataset['changed'] ?? ''}`;
  });
}
