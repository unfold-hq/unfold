/** `value` cut after `max` characters. */
export function clip(value, max) {
    const text = String(value ?? '').trim();
    return text.length <= max ? text : `${text.slice(0, max)}…`;
}
/** An amount of US dollars, rounded to cents. */
export function cents(value) { return Math.round((Number(value) || 0) * 100) / 100; }
/** An amount of US dollars as a confirmation writes it. */
export function usd(value) { return `$${value.toFixed(2)}`; }
/** A state as people read it. */
export const plain = (state) => String(state ?? '').replaceAll('_', ' ');
/** A Work Item by its number and title. */
export const quoted = (item) => `Work Item ${item.id} "${clip(item.title, 120)}"`;
/** What every confirmation starts with in the demo. */
export const demoSays = (demo) => demo ? 'Illustrative demo: nothing real changes. ' : '';
