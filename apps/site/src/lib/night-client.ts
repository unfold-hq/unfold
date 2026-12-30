import { WHOLE_NIGHT, nightWith } from '../data/night.ts';
import { fill } from '../i18n/fill.ts';
import { dollars } from './dollars.ts';

/** Moves the budget along with the slider and tells at what time the work then stops. */
export function budgetTheNight(night: HTMLElement): void {
  const slider = night.querySelector<HTMLInputElement>('[data-budget]');
  const amount = night.querySelector<HTMLElement>('[data-amount]');
  const line = night.querySelector<SVGLineElement>('[data-line]');
  const morning = night.querySelector<HTMLElement>('[data-morning]');
  const bill = night.querySelector<HTMLElement>('[data-bill]');
  const spent = [...night.querySelectorAll<SVGRectElement>('[data-dollars]')];
  const language = night.dataset['language'] ?? 'en';
  if (!slider || !amount || !line || !morning || !bill) return;

  const update = () => {
    const budget = Number(slider.value);
    const course = nightWith(budget);
    const amounts = {
      at: course.at,
      bill: dollars(Math.min(budget, WHOLE_NIGHT), language),
      whole: dollars(WHOLE_NIGHT, language),
    };
    amount.textContent = dollars(budget, language);
    line.setAttribute('x1', String(budget));
    line.setAttribute('x2', String(budget));
    for (const bar of spent)
      bar.setAttribute('width', String(Math.min(Number(bar.dataset['dollars']), budget)));
    const outcome = fill(morning.dataset[course.morning] ?? '', amounts);
    morning.textContent = outcome;
    bill.textContent = fill(
      (course.morning === 'whole' ? bill.dataset['agreed'] : bill.dataset['less']) ?? '',
      amounts,
    );
    slider.setAttribute('aria-valuetext', `${amount.textContent}. ${outcome}`);
  };

  slider.addEventListener('input', update);
  update();
}
