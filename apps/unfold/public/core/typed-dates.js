const digit = /^\d$/, edits = /^(?:Backspace|Delete|ArrowUp|ArrowDown)$/;
const wholeDate = 8;

/**
 * Browsers report a change after every digit of a typed date, and a page that draws itself again on that takes the
 * field away from under the next digit. So a typed date waits until it was typed in one go, or until the person
 * leaves the field or presses Enter. A date picked from the calendar goes on at once, and so does every other field.
 * @param {(event: Event) => void} take Gets the change that counts.
 */
export function typedDates(take) {
  const inOneGo = new WeakMap(), waits = new WeakSet();
  const leave = event => { inOneGo.delete(event.target); if (waits.delete(event.target)) take(event); };
  return {
    key({ target, key }) {
      if (target.type !== 'date') return;
      if (key === 'Enter') leave({ target });
      else if (digit.test(key)) inOneGo.set(target, (inOneGo.get(target) ?? 0) + 1);
      else if (edits.test(key) || inOneGo.has(target)) inOneGo.set(target, 0);
    },
    change(event) {
      const digits = inOneGo.get(event.target);
      if (digits === undefined) return take(event);
      waits.add(event.target);
      if (digits === wholeDate) leave(event);
    },
    leave,
  };
}
