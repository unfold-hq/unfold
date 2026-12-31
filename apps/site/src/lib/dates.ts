import { LOCALE_TAGS, type Locale } from '../i18n/config.ts';

export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function longDate(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(LOCALE_TAGS[locale], {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(date);
}
