/** What somebody can tap on the home page, in the order it stands there. */
export const LIMIT_CHOICES = [
  { id: 'bugs', kind: 'routine' },
  { id: 'architecture', kind: 'thinking' },
  { id: 'tests', kind: 'routine' },
  { id: 'updates', kind: 'routine' },
  { id: 'design', kind: 'thinking' },
  { id: 'screens', kind: 'routine' },
  { id: 'docs', kind: 'routine' },
  { id: 'puzzle', kind: 'thinking' },
] as const;

export type WorkKind = (typeof LIMIT_CHOICES)[number]['kind'];
export type ResultKey = 'start' | 'some' | 'one' | 'every' | 'thinking';

/** Which sentence fits what somebody tapped, with the numbers that go in it. */
export function limitResult(kinds: readonly WorkKind[]): {
  key: ResultKey;
  routine: number;
  total: number;
} {
  const total = kinds.length;
  const routine = kinds.filter((kind) => kind === 'routine').length;
  const key: ResultKey =
    total === 0
      ? 'start'
      : routine === 0
        ? 'thinking'
        : routine < total
          ? 'some'
          : total === 1
            ? 'one'
            : 'every';
  return { key, routine, total };
}
