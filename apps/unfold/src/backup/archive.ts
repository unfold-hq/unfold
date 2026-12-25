import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';

const mark = Buffer.from('UNFOLD-BACKUP-1\n');
const saltBytes = 16;
const ivBytes = 12;
const proofBytes = 16;
const tagBytes = 16;
const headerBytes = mark.length + saltBytes + ivBytes + proofBytes;

const archiveKey = (storeKey: Buffer, salt: Buffer) => Buffer.from(hkdfSync('sha256', storeKey, salt, 'unfold-backup', 32));
const proofOf = (key: Buffer) => createHmac('sha256', key).update('unfold-backup-proof').digest().subarray(0, proofBytes);

/** The backup was made under another store key than the ones given. */
export class OtherStoreKeyError extends Error {}

/**
 * Compresses the file at `source` and encrypts it with AES-256-GCM under a key derived from the store key, so whoever
 * can read the bucket cannot read the backup. Answers the size and SHA-256 of the archive written to `destination`.
 */
export async function packBackup(source: string, destination: string, storeKey: Buffer): Promise<{ bytes: number; sha256: string }> {
  const salt = randomBytes(saltBytes);
  const iv = randomBytes(ivBytes);
  const key = archiveKey(storeKey, salt);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const hash = createHash('sha256');
  let bytes = 0;
  await pipeline(createReadStream(source), createGzip(), cipher, async function* (chunks: AsyncIterable<Buffer>) {
    const counted = (chunk: Buffer) => { hash.update(chunk); bytes += chunk.length; return chunk; };
    yield counted(Buffer.concat([mark, salt, iv, proofOf(key)]));
    for await (const chunk of chunks) yield counted(chunk);
    yield counted(cipher.getAuthTag());
  }, createWriteStream(destination, { mode: 0o600 }));
  return { bytes, sha256: hash.digest('hex') };
}

/** Decrypts and unpacks an archive of {@link packBackup} with whichever of `storeKeys` made it; a damaged archive throws. */
export async function unpackBackup(source: string, destination: string, storeKeys: Buffer[]): Promise<void> {
  const file = await open(source);
  let header: Buffer;
  let tag: Buffer;
  let end: number;
  try {
    const { size } = await file.stat();
    if (size < headerBytes + tagBytes) throw new Error('the backup is cut off');
    end = size - tagBytes;
    header = (await file.read(Buffer.alloc(headerBytes), 0, headerBytes, 0)).buffer;
    tag = (await file.read(Buffer.alloc(tagBytes), 0, tagBytes, end)).buffer;
  } finally { await file.close(); }
  if (!header.subarray(0, mark.length).equals(mark)) throw new Error('the object is not an Unfold backup');
  const salt = header.subarray(mark.length, mark.length + saltBytes);
  const iv = header.subarray(mark.length + saltBytes, headerBytes - proofBytes);
  const proof = header.subarray(headerBytes - proofBytes);
  const key = storeKeys.map(storeKey => archiveKey(storeKey, salt)).find(candidate => timingSafeEqual(proofOf(candidate), proof));
  if (!key) throw new OtherStoreKeyError('the backup was made under another store key; set UNFOLD_STORE_KEY to the key Unfold used then');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  await pipeline(createReadStream(source, { start: headerBytes, end: end - 1 }), decipher, createGunzip(), createWriteStream(destination, { mode: 0o600 }));
}
