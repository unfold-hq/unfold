// @ts-nocheck
type Json = Record<string, any>;

/** `value` cut after `max` characters. */
export function clip(value: unknown, max: number): string {
  const text = String(value ?? '').trim();
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}

/** An amount of US dollars, rounded to cents. */
export function cents(value: unknown): number { return Math.round((Number(value) || 0) * 100) / 100; }
/** An amount of US dollars as a confirmation writes it. */
export function usd(value: number): string { return `$${value.toFixed(2)}`; }
/** A state as people read it. */
export const plain = (state: unknown): string => String(state ?? '').replaceAll('_', ' ');
/** A Work Item by its number and title. */
export const quoted = (item: Json): string => `Work Item ${item.id} "${clip(item.title, 120)}"`;
/** What every confirmation starts with in the demo. */
export const demoSays = (demo: boolean): string => demo ? 'Illustrative demo: nothing real changes. ' : '';
