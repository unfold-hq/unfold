const running = new Map<string, Promise<unknown>>();

/** Uses a refresh token once: a provider refuses it the second time, so everyone who needs it at the same moment shares one answer. */
export function renewed<T>(refreshToken: string, exchange: () => Promise<T>): Promise<T> {
  const shared = running.get(refreshToken) as Promise<T> | undefined;
  if (shared) return shared;
  const exchanged = exchange().finally(() => running.delete(refreshToken));
  running.set(refreshToken, exchanged);
  return exchanged;
}

/** A link request that failed, with the HTTP status Unfold answers and a stable code. */
export class LinkError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}
