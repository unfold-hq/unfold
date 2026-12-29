import { PloegError } from './ploeg.ts';
import type { PloegProofFile } from './ploeg-port.ts';

/** The largest film or picture Unfold hands on: a film of a hundred seconds is about half of it. */
export const mostFileBytes = 50 * 1024 * 1024;
const handedOn = new Set(['video/webm', 'video/mp4', 'image/png', 'image/jpeg', 'image/webp']);
const gone = () => new PloegError(404, 'change_proof_gone', 'The forge no longer has this file. It removes what a CI job made after a while.');
const unread = () => new PloegError(503, 'ploeg_unavailable', 'Ploeg could not hand on this file. Try again in a moment.');
const tooLarge = () => new PloegError(502, 'change_proof_too_large', `This file is larger than the ${mostFileBytes / 1024 / 1024} MiB Unfold shows. Open the CI job to see it.`);

async function bytes(response: Response): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > mostFileBytes) throw tooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Reads one film or picture from Ploeg's operator API, which hands it on from the forge. Any other kind of file is refused. */
export async function readPloegFile(address: string, token: string, timeoutMs = 60_000): Promise<PloegProofFile> {
  try {
    const response = await fetch(address, { headers: { authorization: `Bearer ${token}` }, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
    const mediaType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (response.ok && handedOn.has(mediaType) && Number(response.headers.get('content-length') ?? 0) <= mostFileBytes) return { mediaType, content: await bytes(response) };
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 404 || response.status === 502) throw gone();
    throw response.ok && handedOn.has(mediaType) ? tooLarge() : unread();
  } catch (error) {
    if (error instanceof PloegError) throw error;
    throw unread();
  }
}
