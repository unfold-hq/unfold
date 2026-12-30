import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { gzipSync } from 'node:zlib';
import { acceptsCoding, matchesEtag } from './static.ts';

type Copy = { content: Buffer; etag: string };

/** A JSON answer that stays the same while the server runs: written and compressed once, and answered with a 304 to a browser that already has it. */
export class KeptAnswer {
  private readonly load: () => unknown;
  private plain?: Copy;
  private gzipped?: Copy;

  constructor(load: () => unknown) { this.load = load; }

  /** Answers a GET with the copy the client takes. */
  serve(req: IncomingMessage, res: ServerResponse): void {
    const compressed = acceptsCoding(req.headers['accept-encoding'], 'gzip');
    const { content, etag } = compressed ? this.compressedCopy() : this.plainCopy();
    const headers = { 'Cache-Control': 'private, no-cache', ETag: etag, Vary: 'Accept-Encoding' };
    if (matchesEtag(req.headers['if-none-match'], etag)) { res.writeHead(304, headers); res.end(); return; }
    res.writeHead(200, { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': content.length, ...(compressed ? { 'Content-Encoding': 'gzip' } : {}) });
    res.end(content);
  }

  private plainCopy(): Copy {
    if (this.plain) return this.plain;
    const content = Buffer.from(JSON.stringify(this.load()));
    return this.plain = { content, etag: `"${createHash('sha256').update(content).digest('base64url').slice(0, 32)}"` };
  }

  private compressedCopy(): Copy {
    if (this.gzipped) return this.gzipped;
    const { content, etag } = this.plainCopy();
    return this.gzipped = { content: gzipSync(content), etag: `${etag.slice(0, -1)}-gzip"` };
  }
}
