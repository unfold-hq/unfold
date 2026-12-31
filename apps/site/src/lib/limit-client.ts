import { limitLine } from '../data/limit-question.ts';
import { fill } from '../i18n/fill.ts';

/** Says what is left of the limit after each tap, and takes the work that was given away along to the sign-up form. */
export function answerLimitQuestion(question: HTMLElement): void {
  const boxes = [...question.querySelectorAll<HTMLInputElement>('[data-give]')];
  const line = question.querySelector<HTMLElement>('[data-limit-line]');
  const form = document.querySelector<HTMLFormElement>('form[data-signup]');
  const interest = form?.querySelector<HTMLInputElement>('input[name="interest"]');
  const picked = form?.querySelector<HTMLElement>('[data-signup-picked]');

  const say = (key: string, given: number) => {
    if (line) line.textContent = fill(line.dataset[key] ?? '', { given: String(given) });
  };

  const update = () => {
    const given = boxes.filter((box) => box.checked).map((box) => box.value);
    say(limitLine(given.length), given.length);
    const answer = given.join(', ');
    if (interest) interest.value = answer;
    if (picked) {
      picked.hidden = given.length === 0;
      picked.textContent = `${picked.dataset['lead'] ?? ''} ${answer.toLowerCase()}.`;
    }
  };

  for (const box of boxes) box.addEventListener('change', update);
  for (const kept of question.querySelectorAll<HTMLElement>('[data-keep]'))
    kept.addEventListener('click', () => say('keep', 0));
  update();
}
