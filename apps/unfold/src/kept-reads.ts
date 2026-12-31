/**
 * Answers a read from memory until its time is up, and lets reads of the same key that overlap share one answer. A read
 * whose `version` differs from the kept one, or that asks for a `fresh` answer, reads again. A failed read is not kept.
 */
export class KeptReads<T> {
  private readonly keepMs: number;
  private readonly most: number;
  private readonly clock: () => number;
  private readonly kept = new Map<string, { version: string; until: number; answer: Promise<T> }>();

  constructor({ keepMs, most = 500, clock = () => Date.now() }: { keepMs: number; most?: number; clock?: () => number }) {
    this.keepMs = keepMs;
    this.most = most;
    this.clock = clock;
  }

  read(key: string, load: () => Promise<T>, { version = '', fresh = false }: { version?: string; fresh?: boolean } = {}): Promise<T> {
    const known = this.kept.get(key);
    if (!fresh && known && known.version === version && known.until > this.clock()) return known.answer;
    const entry = { version, until: this.clock() + this.keepMs, answer: load() };
    this.kept.delete(key);
    this.kept.set(key, entry);
    if (this.kept.size > this.most) this.kept.delete(this.kept.keys().next().value!);
    entry.answer.catch(() => { if (this.kept.get(key) === entry) this.kept.delete(key); });
    return entry.answer;
  }

  forget(): void { this.kept.clear(); }
}
