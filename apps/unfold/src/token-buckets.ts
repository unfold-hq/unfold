/** One token bucket: `burst` requests at once, refilled at `perMinute`. */
export type BucketRate = { perMinute: number; burst: number };

const maxBuckets = 20_000;

/** Reads a configured bucket rate over its `fallback`; throws a message that starts with `label` otherwise. */
export function bucketRate(raw: unknown, fallback: BucketRate, label: string): BucketRate {
  if (raw === undefined) return { ...fallback };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(key => key !== 'perMinute' && key !== 'burst')) throw new Error(`${label} takes perMinute and burst`);
  const entry = raw as Record<string, unknown>;
  const read = (value: unknown, fallbackValue: number, name: string) => {
    const number = value ?? fallbackValue;
    if (!Number.isInteger(number) || (number as number) < 1 || (number as number) > 100_000) throw new Error(`${label}.${name} must be a whole number from 1 to 100000`);
    return number as number;
  };
  return { perMinute: read(entry.perMinute, fallback.perMinute, 'perMinute'), burst: read(entry.burst, fallback.burst, 'burst') };
}

type Bucket = { tokens: number; at: number; rate: BucketRate };

/** Token buckets kept in memory, per process. A refusal says how many seconds until one more request fits. */
export class TokenBuckets {
  private readonly buckets = new Map<string, Bucket>();
  private readonly now: () => number;
  constructor(now: () => number = Date.now) { this.now = now; }

  private bucket(key: string, rate: BucketRate): Bucket {
    const at = this.now();
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.rate.burst !== rate.burst || bucket.rate.perMinute !== rate.perMinute) {
      if (!bucket && this.buckets.size >= maxBuckets) this.prune(at);
      bucket = { tokens: Math.min(bucket?.tokens ?? rate.burst, rate.burst), at, rate };
      this.buckets.set(key, bucket);
    }
    bucket.tokens = Math.min(rate.burst, bucket.tokens + ((at - bucket.at) / 60_000) * rate.perMinute);
    bucket.at = at;
    return bucket;
  }

  private prune(at: number): void {
    for (const [key, bucket] of this.buckets) if (bucket.tokens + ((at - bucket.at) / 60_000) * bucket.rate.perMinute >= bucket.rate.burst) this.buckets.delete(key);
    if (this.buckets.size >= maxBuckets) this.buckets.clear();
  }

  /** Takes one token for `key`; the seconds to wait when none is left, otherwise 0. */
  take(key: string, rate: BucketRate): number {
    const bucket = this.bucket(key, rate);
    if (bucket.tokens >= 1) { bucket.tokens -= 1; return 0; }
    return Math.max(1, Math.ceil(((1 - bucket.tokens) / rate.perMinute) * 60));
  }
}
