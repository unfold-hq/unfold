import { limitResult, type WorkKind } from '../data/limit-question.ts';
import { fill } from '../i18n/fill.ts';

/** Shows what somebody can give away as soon as they tap, and takes the taps along to the sign-up form. */
export function answerLimitQuestion(question: HTMLElement): void {
  const boxes = [...question.querySelectorAll<HTMLInputElement>('[data-choice]')];
  const blocks = [...question.querySelectorAll<HTMLElement>('[data-block]')];
  const verdict = question.querySelector<HTMLElement>('[data-verdict]');
  const form = document.querySelector<HTMLFormElement>('form[data-signup]');
  const interest = form?.querySelector<HTMLInputElement>('input[name="interest"]');
  const picked = form?.querySelector<HTMLElement>('[data-signup-picked]');

  const update = () => {
    const chosen = boxes.filter((box) => box.checked);
    const kinds = chosen.map((box) => box.dataset['kind'] as WorkKind);
    const { key, routine, total } = limitResult(kinds);
    const names = new Set(chosen.map((box) => box.value));
    for (const block of blocks)
      block.hidden = total > 0 && !names.has(block.dataset['block'] ?? '');
    if (total) question.style.setProperty('--total', String(total));
    else question.style.removeProperty('--total');
    if (verdict)
      verdict.textContent = fill(verdict.dataset[key] ?? '', {
        routine: String(routine),
        total: String(total),
      });
    const answer = [...names].join(', ');
    if (interest) interest.value = answer;
    if (picked) {
      picked.hidden = total === 0;
      picked.textContent = `${picked.dataset['lead'] ?? ''} ${answer.toLowerCase()}.`;
    }
  };

  for (const box of boxes) box.addEventListener('change', update);
  update();
}
