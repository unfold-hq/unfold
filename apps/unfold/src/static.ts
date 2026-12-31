import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gzip, constants } from 'node:zlib';

const compress = promisify(gzip);
const mediaTypes: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8' };
const compressible = new Set(['text/css', 'text/javascript', 'text/html', 'image/svg+xml', 'application/manifest+json', 'application/json']);
const cacheLimit = 512;

const mediaType = (file: string): string => mediaTypes[file.slice(file.lastIndexOf('.'))] ?? 'text/javascript; charset=utf-8';

type Entry = { mtimeMs: number; size: number; content: Buffer; etag: string; gzipped?: Promise<Buffer | null> };

function missing(): never { throw Object.assign(new Error('Unfold has no page at this address. Open Unfold from its start page.'), { status: 404, code: 'not_found' }); }

/** The address of a file from the browser build. Its name carries the hash of its content, so a changed file gets another address. */
export const builtAsset = /^\/(assets\/[A-Za-z0-9][A-Za-z0-9._-]*-[A-Za-z0-9_-]{8}\.(?:js|css|svg|png|ico|woff2))$/;

/** Reports whether an Accept-Encoding header names `coding` with a non-zero quality. */
export function acceptsCoding(header: string | string[] | undefined, coding: 'br' | 'gzip'): boolean {
  const value = Array.isArray(header) ? header.join(',') : header ?? '';
  return value.split(',').some(part => {
    const [name, ...parameters] = part.split(';').map(piece => piece.trim().toLowerCase());
    if (name !== coding && name !== `x-${coding}`) return false;
    const quality = parameters.find(parameter => parameter.startsWith('q='));
    return quality === undefined || Number(quality.slice(2)) > 0;
  });
}

/** Reports whether an If-None-Match header names `etag` (weak comparison) or is `*`. */
export function matchesEtag(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  return header.split(',').map(tag => tag.trim().replace(/^W\//, '')).some(tag => tag === '*' || tag === etag);
}

/** Serves files from the public directory with a strong content-hash ETag, 304 revalidation and cached gzip for text types. */
export class StaticFiles {
  private readonly root: string;
  private readonly entries = new Map<string, Entry>();
  constructor(root: string) { this.root = root; }

  /** Answers a GET for `file`; a missing file is a 404 unless `registered` names a file the application ships, which is a server fault. */
  async serve(req: IncomingMessage, res: ServerResponse, file: string, registered: boolean, varies = 'Accept-Encoding'): Promise<void> {
    const entry = await this.entry(file, registered);
    const type = mediaType(file);
    const textual = compressible.has(type.split(';')[0]);
    const gzipped = textual && acceptsCoding(req.headers['accept-encoding'], 'gzip') ? await (entry.gzipped ??= compress(entry.content, { level: constants.Z_BEST_COMPRESSION }).then(body => body.length < entry.content.length ? body : null, () => null)) : null;
    const etag = gzipped ? `${entry.etag.slice(0, -1)}-gzip"` : entry.etag;
    const headers: Record<string, string | number> = { 'Cache-Control': 'no-cache', ETag: etag, ...(textual ? { Vary: varies } : {}) };
    if (matchesEtag(req.headers['if-none-match'], etag)) { res.writeHead(304, headers); res.end(); return; }
    const body = gzipped ?? entry.content;
    res.writeHead(200, { ...headers, 'Content-Type': type, 'Content-Length': body.length, ...(gzipped ? { 'Content-Encoding': 'gzip' } : {}) });
    res.end(body);
  }

  private async entry(file: string, registered: boolean): Promise<Entry> {
    const path = join(this.root, file);
    const info = await stat(path).catch(error => { if (!registered && ['ENOENT', 'ENOTDIR'].includes(error?.code)) missing(); throw error; });
    if (!info.isFile()) { if (!registered) missing(); throw Object.assign(new Error(`${file} is not a file`), { code: 'EISDIR' }); }
    const cached = this.entries.get(path);
    if (cached && cached.mtimeMs === info.mtimeMs && cached.size === info.size) return cached;
    const content = await readFile(path);
    const entry: Entry = { mtimeMs: info.mtimeMs, size: info.size, content, etag: `"${createHash('sha256').update(content).digest('base64url').slice(0, 32)}"` };
    this.entries.delete(path);
    if (this.entries.size >= cacheLimit) this.entries.delete(this.entries.keys().next().value!);
    this.entries.set(path, entry);
    return entry;
  }
}

const languageCookie = /(?:^|;\s*)unfold_language=([a-z]{2})(?:;|$)/;

/** The language this browser chose, a code such as `nl`, or undefined when it never did. */
export const chosenLanguage = (req: IncomingMessage): string | undefined => languageCookie.exec(req.headers.cookie ?? '')?.[1];

/** The entry page of the browser build in the language this browser chose. The build has a page for each language beside the English `index.html`. */
export class BuiltPage {
  private readonly root: string;
  private readonly files: StaticFiles;
  constructor(root: string) { this.root = root; this.files = new StaticFiles(root); }

  /** Answers a GET for the page. A language this build does not have opens in English. */
  async serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const language = chosenLanguage(req);
    const page = language && await stat(join(this.root, `${language}.html`)).then(info => info.isFile(), () => false) ? `${language}.html` : 'index.html';
    await this.files.serve(req, res, page, true, 'Accept-Encoding, Cookie');
  }
}

const copies = [['br', '.br'], ['gzip', '.gz']] as const;

/** Serves the files of the browser build under `/assets/`: browsers keep them for good, and the build already wrote the compressed copies. */
export class BuiltFiles {
  private readonly root: string;
  private readonly contents = new Map<string, Promise<Buffer | null>>();
  constructor(root: string) { this.root = root; }

  /** Answers a GET for `file`, a path that `builtAsset` matched. A file of another release is a 404 that nobody keeps. */
  async serve(req: IncomingMessage, res: ServerResponse, file: string): Promise<void> {
    const type = mediaType(file);
    const textual = compressible.has(type.split(';')[0]);
    const found = (textual ? await this.compressed(req, file) : undefined) ?? { body: await this.read(file) };
    if (!found.body) missing();
    res.writeHead(200, { 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Type': type, 'Content-Length': found.body.length, ...(textual ? { Vary: 'Accept-Encoding' } : {}), ...('coding' in found ? { 'Content-Encoding': found.coding } : {}) });
    res.end(found.body);
  }

  private async compressed(req: IncomingMessage, file: string): Promise<{ body: Buffer; coding: string } | undefined> {
    for (const [coding, suffix] of copies) {
      const body = acceptsCoding(req.headers['accept-encoding'], coding) ? await this.read(`${file}${suffix}`) : null;
      if (body) return { body, coding };
    }
    return undefined;
  }

  private read(file: string): Promise<Buffer | null> {
    const known = this.contents.get(file);
    if (known) return known;
    const content = readFile(join(this.root, file)).catch(error => {
      this.contents.delete(file);
      if (error?.code === 'ENOENT') return null;
      throw error;
    });
    this.contents.set(file, content);
    return content;
  }
}
