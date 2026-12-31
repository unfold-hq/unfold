import { Worker } from 'node:worker_threads';

const waitMs = 30_000;
const mostChars = 512 * 1024;

/**
 * The selectable text of a PDF, page after page, or '' when it holds none, such as a scan, or cannot be opened. A client's
 * PDF is opened in a thread of its own with bounded memory and time, so a broken one never stops Unfold.
 */
export function pdfText(content: Uint8Array): Promise<string> {
  return new Promise(resolve => {
    const worker = new Worker(new URL('./pdf-worker.ts', import.meta.url), { workerData: new Uint8Array(content), env: {}, resourceLimits: { maxOldGenerationSizeMb: 256 }, stdout: true, stderr: true });
    const end = (text: string) => { clearTimeout(timer); resolve(text); void worker.terminate(); };
    const timer = setTimeout(() => end(''), waitMs);
    worker.once('message', (pages: string[]) => end(pages.map(page => page.trim()).filter(Boolean).join('\n\n').slice(0, mostChars)));
    worker.once('error', () => end(''));
    worker.once('exit', () => end(''));
  });
}
