const monthsOf = (language: string) => Array.from({ length: 12 }, (_, month) => new Intl.DateTimeFormat(language, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, month, 1))).toLowerCase());
const iso = (year: number, month: number, day: number) => {
  const date = new Date(Date.UTC(year, month, day));
  return date.getUTCMonth() === month ? date.toISOString().slice(0, 10) : null;
};

/** The days a text names in words, such as "1 May" or "May 1, 2027". A day without a year is the first one from `from` on. */
export function daysNamed(text: string, language: string, from: string): string[] {
  const months = monthsOf(language), names = months.join('|');
  const pattern = new RegExp(`(?<!\\d)(?:(\\d{1,2})(?:\\.|er|\\s+de)?\\s+(${names})(?!\\p{L})|(?<!\\p{L})(${names})\\s+(\\d{1,2})(?!\\d))(?:,?\\s+(\\d{4}))?`, 'giu');
  return [...text.matchAll(pattern)].flatMap(([, before, first, second, after, year]) => {
    const month = months.indexOf((first ?? second)!.toLowerCase()), day = Number(before ?? after);
    if (year) return iso(Number(year), month, day) ?? [];
    const start = Number(from.slice(0, 4)), here = iso(start, month, day);
    return (here && here >= from ? here : iso(start + 1, month, day)) ?? [];
  });
}
