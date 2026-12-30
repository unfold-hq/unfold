import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const unfoldSource = fileURLToPath(new URL('../../unfold/src/', import.meta.url));

interface UnfoldApplication {
  server: Server;
  close(): Promise<void>;
}

/** Starts Unfold's deterministic demo in-process on a free local port. */
export async function startDemo(
  dataDir: string,
): Promise<{ app: UnfoldApplication; base: string }> {
  const previous = process.env['UNFOLD_DATA_DIR'];
  process.env['UNFOLD_DATA_DIR'] = dataDir;
  const main = (await import(pathToFileURL(join(unfoldSource, 'main.ts')).href)) as {
    createApplication(config: unknown): Promise<UnfoldApplication>;
  };
  const config = (await import(pathToFileURL(join(unfoldSource, 'config.ts')).href)) as {
    loadConfig(argv: string[]): unknown;
  };
  const demoConfig = config.loadConfig(['--demo']);
  if (previous === undefined) delete process.env['UNFOLD_DATA_DIR'];
  else process.env['UNFOLD_DATA_DIR'] = previous;
  const app = await main.createApplication(demoConfig);
  await new Promise<void>((done) => app.server.listen(0, '127.0.0.1', done));
  const { port } = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${port}` };
}
