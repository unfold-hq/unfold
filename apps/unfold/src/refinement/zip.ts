import { inflateRawSync } from 'node:zlib';

/** One file of a zip: its path, its unpacked size as the zip states it, and its content on request. */
export type ZipEntry = { path: string; bytes: number; read: () => Buffer };

const endSignature = 0x06054b50;
const centralSignature = 0x02014b50;
const localSignature = 0x04034b50;
const endSize = 22;
const longestComment = 65_535;

/** A zip Unfold cannot open. */
export class ZipError extends Error {}

function endOf(zip: Buffer): number {
  for (let at = zip.length - endSize; at >= Math.max(0, zip.length - endSize - longestComment); at -= 1) if (zip.readUInt32LE(at) === endSignature) return at;
  throw new ZipError('This is not a complete zip file.');
}

function content(zip: Buffer, { method, packed, bytes, offset }: { method: number; packed: number; bytes: number; offset: number }): Buffer {
  if (offset + 30 > zip.length || zip.readUInt32LE(offset) !== localSignature) throw new ZipError('The zip file is damaged.');
  const start = offset + 30 + zip.readUInt16LE(offset + 26) + zip.readUInt16LE(offset + 28);
  const data = zip.subarray(start, start + packed);
  if (method === 0) return Buffer.from(data);
  if (method !== 8) throw new ZipError('The zip file uses a compression Unfold does not read.');
  try { return inflateRawSync(data, { maxOutputLength: Math.max(1, bytes) }); } catch { throw new ZipError('The zip file is damaged.'); }
}

/** Lists the files of a zip without unpacking them. Paths that leave the zip are dropped, and at most `most` files are listed. Throws a {@link ZipError} for a file that is not a readable zip. */
export function zipEntries(zip: Buffer, most = 20_000): ZipEntry[] {
  if (zip.length < endSize) throw new ZipError('This is not a complete zip file.');
  const end = endOf(zip);
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const entries: ZipEntry[] = [];
  for (let index = 0; index < count && entries.length < most; index += 1) {
    if (at + 46 > zip.length || zip.readUInt32LE(at) !== centralSignature) throw new ZipError('The zip file is damaged.');
    const flags = zip.readUInt16LE(at + 8);
    const method = zip.readUInt16LE(at + 10);
    const packed = zip.readUInt32LE(at + 20);
    const bytes = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28);
    const offset = zip.readUInt32LE(at + 42);
    const path = zip.subarray(at + 46, at + 46 + nameLength).toString('utf8').replace(/\\/g, '/');
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    if (path.endsWith('/') || path.startsWith('/') || path.split('/').includes('..')) continue;
    if (flags & 1) throw new ZipError('The zip file has a password. Pack it again without one.');
    entries.push({ path, bytes, read: () => content(zip, { method, packed, bytes, offset }) });
  }
  return entries;
}
