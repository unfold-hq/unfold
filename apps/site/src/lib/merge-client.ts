/** Shows what the example change really does once somebody has chosen, and brings the question back on request. */
export function askToMerge(question: HTMLElement): void {
  const verdict = question.querySelector<HTMLElement>('.verdict');

  for (const button of question.querySelectorAll<HTMLButtonElement>('[data-choice]'))
    button.addEventListener('click', () => {
      question.dataset['answer'] = button.dataset['choice'];
      verdict?.focus({ preventScroll: true });
      question.scrollIntoView({ block: 'start' });
    });

  question.querySelector('[data-again]')?.addEventListener('click', () => {
    delete question.dataset['answer'];
    question.querySelector<HTMLButtonElement>('[data-choice]')?.focus();
  });
}
