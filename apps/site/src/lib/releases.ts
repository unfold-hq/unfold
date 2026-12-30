import { curly } from './typography.ts';

export interface ReleasedChanges {
  version: string;
  date: string | null;
  changes: string[];
}

export interface FragmentLike {
  id: string;
  type: string;
  highlight: boolean;
  summary: string;
  details: string;
}

export interface News {
  id: string;
  summary: string;
  highlight: boolean;
  /** The first paragraph under a highlight; the others stay one sentence. */
  detail?: string;
}

export interface Release {
  version: string;
  date: string;
  news: News[];
}

const NEWS_LIMIT = 60;
const LEAD_WITHOUT_HIGHLIGHT = 3;

const isProse = (paragraph: string) => !/^(#|[-*+] |\d+\. |\||```)/.test(paragraph);

function newsOf({ id, summary, highlight, details }: FragmentLike): News {
  const [first = ''] = details.split(/\n\s*\n/);
  const detail = first.replace(/\s*\n\s*/g, ' ').trim();
  return highlight && detail && isProse(detail)
    ? { id, summary, highlight, detail }
    : { id, summary, highlight };
}

/** The newest release, whatever it held, and after it the releases that added something, until there is enough news to read. */
export function recentReleases(
  released: readonly ReleasedChanges[],
  fragments: ReadonlyMap<string, FragmentLike>,
  limit = NEWS_LIMIT,
): Release[] {
  const releases: Release[] = [];
  let told = 0;
  for (const { version, date, changes } of released) {
    if (!date) continue;
    if (told >= limit) break;
    const news = changes
      .map((id) => fragments.get(id))
      .filter((fragment) => fragment?.type === 'added')
      .map((fragment) => fragment as FragmentLike)
      .sort((a, b) => Number(b.highlight) - Number(a.highlight) || a.id.localeCompare(b.id))
      .map(newsOf);
    if (news.length === 0 && releases.length > 0) continue;
    releases.push({ version, date, news });
    told += news.length;
  }
  return releases;
}

/** The first of these versions, newest first, that is published. */
export async function firstPublished(
  versions: readonly string[],
  isPublished: (version: string) => Promise<boolean>,
): Promise<string | undefined> {
  for (const version of versions) if (await isPublished(version)) return version;
  return undefined;
}

export interface NewsDay {
  day: string;
  news: News[];
}

/** The news per day it was released, newest day first. */
export function newsPerDay(releases: readonly Release[]): NewsDay[] {
  const days = new Map<string, News[]>();
  for (const { date, news } of releases) {
    if (news.length === 0) continue;
    const day = date.slice(0, 10);
    days.set(day, [...(days.get(day) ?? []), ...news]);
  }
  return [...days].map(([day, news]) => ({
    day,
    news: news.toSorted((a, b) => Number(b.highlight) - Number(a.highlight)),
  }));
}

/** What a day opens with, its highlights or else its first few additions, and what a reader can unfold. */
export function leadAndRest(news: readonly News[]): { lead: News[]; rest: News[] } {
  const highlights = news.filter(({ highlight }) => highlight);
  const lead = highlights.length > 0 ? highlights : news.slice(0, LEAD_WITHOUT_HIGHLIGHT);
  return { lead, rest: news.filter((item) => !lead.includes(item)) };
}

export interface TextPart {
  text: string;
  style: 'plain' | 'strong' | 'code';
}

/** A release note's text with the parts it marks in bold or as code apart, curly quotes in the rest, and the words of a link without its address. */
export function noteParts(note: string): TextPart[] {
  return note
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
    .filter(Boolean)
    .map((piece) => {
      if (piece.startsWith('**')) return { text: curly(piece.slice(2, -2)), style: 'strong' };
      if (piece.startsWith('`')) return { text: piece.slice(1, -1), style: 'code' };
      return { text: curly(piece), style: 'plain' };
    });
}
