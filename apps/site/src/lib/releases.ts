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
}

export interface News {
  id: string;
  summary: string;
  highlight: boolean;
}

export interface Release {
  version: string;
  date: string;
  news: News[];
}

const NEWS_LIMIT = 60;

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
      .map(({ id, summary, highlight }) => ({ id, summary, highlight }));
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

/** The news to show in a few lines: highlights first, each with the day it came out. */
export function headlines(releases: readonly Release[], count: number): (News & { day: string })[] {
  const dated = newsPerDay(releases).flatMap(({ day, news }) =>
    news.map((item) => ({ ...item, day })),
  );
  const chosen = [
    ...dated.filter(({ highlight }) => highlight),
    ...dated.filter(({ highlight }) => !highlight),
  ].slice(0, count);
  return chosen.sort((a, b) => b.day.localeCompare(a.day));
}

export interface TextPart {
  text: string;
  style: 'plain' | 'strong' | 'code';
}

/** A release note's one line, with the parts it marks in bold or as code apart. */
export function noteParts(summary: string): TextPart[] {
  return summary
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
    .filter(Boolean)
    .map((piece) => {
      if (piece.startsWith('**')) return { text: piece.slice(2, -2), style: 'strong' };
      if (piece.startsWith('`')) return { text: piece.slice(1, -1), style: 'code' };
      return { text: piece, style: 'plain' };
    });
}
