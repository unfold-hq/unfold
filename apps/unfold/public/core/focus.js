/**
 * Moves the keyboard to the element with `id` without scrolling. A heading takes the focus too, so that a screen reader
 * says where a person is after a step.
 */
export function focusOn(id) {
  const element = document.getElementById(id);
  if (!element) return;
  if (element.tabIndex < 0 && !element.hasAttribute('tabindex')) element.tabIndex = -1;
  element.focus({ preventScroll: true });
}
