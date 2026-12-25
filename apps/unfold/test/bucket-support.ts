import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHash } from 'node:crypto';
import { signS3Request } from '../src/audit/object-store.ts';

type Stored = { body: string; bytes?: Buffer; headers: IncomingMessage['headers'] };
export type BucketCredentials = { accessKeyId: string; secretAccessKey: string; region: string };

const contentOf = (object: Stored) => object.bytes ?? object.body;

/** An S3 stand-in: checks the SigV4 signature and the body's hash, keeps objects, refuses to overwrite one, pages listings by two. */
export async function bucketStandIn(credentials: BucketCredentials) {
  const objects = new Map<string, Stored>();
  const state = { down: false, listingRefused: false, silent: false, deletesRefused: false, refusedSignatures: 0 };
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const bytes = Buffer.concat(chunks);
    const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
    const sent = Object.fromEntries(Object.entries(req.headers).filter(([name]) => /^(x-amz-|content-md5$|content-type$)/.test(name)).map(([name, value]) => [name, String(value)]));
    const { 'x-amz-date': date, 'x-amz-content-sha256': payloadHash, ...signedExtra } = sent;
    const at = new Date(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${date.slice(9, 11)}:${date.slice(11, 13)}:${date.slice(13, 15)}Z`);
    const expected = signS3Request({ method: req.method ?? 'GET', url, headers: signedExtra, payloadHash, region: credentials.region, accessKeyId: credentials.accessKeyId, secretAccessKey: credentials.secretAccessKey, at });
    const refuse = (status: number, code: string) => { res.writeHead(status); res.end(`<Error><Code>${code}</Code></Error>`); };
    if (state.silent) return;
    if (state.down) return refuse(503, 'SlowDown');
    if (expected.authorization !== req.headers.authorization) { state.refusedSignatures++; return refuse(403, 'SignatureDoesNotMatch'); }
    if (createHash('sha256').update(bytes).digest('hex') !== payloadHash) return refuse(400, 'XAmzContentSHA256Mismatch');
    const key = decodeURIComponent(url.pathname.replace(/^\/bucket\/?/, ''));
    if (req.method === 'PUT') {
      if (objects.has(key)) return refuse(403, 'AccessDenied');
      objects.set(key, { ...(req.headers['content-type'] === 'application/octet-stream' ? { bytes, body: '' } : { body: bytes.toString() }), headers: req.headers });
      res.writeHead(200); return res.end();
    }
    if (req.method === 'DELETE') {
      if (state.deletesRefused) return refuse(403, 'AccessDenied');
      objects.delete(key);
      res.writeHead(204); return res.end();
    }
    if (url.searchParams.get('list-type') === '2') {
      if (state.listingRefused) return refuse(403, 'AccessDenied');
      const all = [...objects.keys()].filter(name => name.startsWith(url.searchParams.get('prefix') ?? '')).sort();
      const from = Number(url.searchParams.get('continuation-token') ?? 0);
      const page = all.slice(from, from + 2);
      const more = from + 2 < all.length;
      res.writeHead(200, { 'content-type': 'application/xml' });
      return res.end(`<ListBucketResult>${page.map(name => `<Contents><Key>${name.replace(/&/g, '&amp;')}</Key><Size>${contentOf(objects.get(name)!).length}</Size></Contents>`).join('')}<IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${from + 2}</NextContinuationToken>` : ''}</ListBucketResult>`);
    }
    const found = objects.get(key);
    if (!found) return refuse(404, 'NoSuchKey');
    res.writeHead(200); res.end(contentOf(found));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/bucket`, objects, state, close: () => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); }) };
}
