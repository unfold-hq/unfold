/** A made-up night: what an agent without a budget has cost by each hour, in whole dollars. */
export const NIGHT = [
  { hour: 23, dollars: 0 },
  { hour: 24, dollars: 3 },
  { hour: 25, dollars: 7 },
  { hour: 26, dollars: 12 },
  { hour: 27, dollars: 18 },
  { hour: 28, dollars: 25 },
  { hour: 29, dollars: 32 },
  { hour: 30, dollars: 40 },
  { hour: 31, dollars: 48 },
] as const;

export const WHOLE_NIGHT = NIGHT[NIGHT.length - 1]?.dollars ?? 0;
export const FIRST_BUDGET = 10;
export const HIGHEST_BUDGET = 50;

const MINUTES = 60;
const twoDigits = (value: number) => String(value).padStart(2, '0');

export const clock = (hour: number, minutes = 0) =>
  `${twoDigits(hour % 24)}:${twoDigits(minutes)}`;

export type Morning = 'nothing' | 'stops' | 'whole';

/** What a budget does to the night: whether anything starts, and at what time the work stops. */
export function nightWith(budget: number): { morning: Morning; at: string } {
  if (budget <= 0) return { morning: 'nothing', at: clock(NIGHT[0].hour) };
  const after = NIGHT.findIndex(({ dollars }) => dollars > budget);
  const from = NIGHT[after - 1];
  const to = NIGHT[after];
  if (!from || !to) return { morning: 'whole', at: clock(NIGHT[NIGHT.length - 1]?.hour ?? 0) };
  const share = (budget - from.dollars) / (to.dollars - from.dollars);
  return { morning: 'stops', at: clock(from.hour, Math.floor(share * MINUTES)) };
}
