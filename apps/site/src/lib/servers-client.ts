const SAYS_COPIED_FOR = 2000;

/** Copies the answer that is on the form at that moment and says so for a while, or selects it where copying is not allowed. */
export function copyAnswer(button: HTMLButtonElement): void {
  const form = button.parentElement;
  const words = button.textContent;

  button.addEventListener('click', async () => {
    const runs = form?.querySelector<HTMLInputElement>('input:checked')?.value ?? '';
    const answer = form?.querySelector(`[data-answer="${runs}"]`);
    if (!answer) return;
    try {
      await navigator.clipboard.writeText(answer.textContent);
    } catch {
      getSelection()?.selectAllChildren(answer);
      return;
    }
    button.textContent = button.dataset['copied'] ?? '';
    setTimeout(() => {
      button.textContent = words;
    }, SAYS_COPIED_FOR);
  });
}
