#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { networkInterfaces, userInfo } from 'node:os';
import { parseArgs } from 'node:util';
import { dockerRun, endOf, removeSandbox, startSandbox } from '../extensions/claude-code/scripts/computer-sandbox.mjs';

const { values: { agent, worker } } = parseArgs({ options: { agent: { type: 'string' }, worker: { type: 'string' } } });
if (!agent || !worker) {
  console.error('Tries to get out of the sandbox an agent has on a person’s own computer, with the images of a Ploeg release:\n\n  node scripts/computer-sandbox-check.mjs --agent ghcr.io/ploeg-hq/agent-runner:<version> --worker ghcr.io/ploeg-hq/ploeg-worker:<version>');
  process.exit(2);
}

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const pod = JSON.parse(read('../test/fixtures/computer-run-pod.json'));
for (const container of [...pod.spec.initContainers, ...pod.spec.containers]) container.image = container.name === 'harness' ? agent : worker;
const session = { id: randomBytes(16).toString('hex'), ticket: randomBytes(32).toString('hex') };
const tickets = new Set();
const claimIsNeverAnswered = request => { tickets.add(request.headers['x-ploeg-computer-ticket'] === session.ticket); };
const service = createServer(claimIsNeverAnswered);
await new Promise(ready => service.listen(0, '0.0.0.0', ready));
const { port } = service.address();
const docker = dockerRun();
const fromAnOrdinaryContainer = () => docker(['run', '--rm', '--pull', 'never', '--add-host', 'host.docker.internal:host-gateway', '--entrypoint', 'bash', agent, '-c', 'timeout 10 bash -c "exec 3<> /dev/tcp/host.docker.internal/$0" && echo open', String(port)], { timeoutMs: 120_000 })
  .then(said => said.trim(), () => 'closed');
let sandbox;

try {
  const began = Date.now();
  sandbox = await startSandbox({ order: { pod, session, relay: '/api/ploeg/computer' }, workItemId: 1, server: `http://localhost:${port}`, docker, said: text => console.error(text) });
  const { base } = sandbox;
  console.log(`Started in ${((Date.now() - began) / 1000).toFixed(1)} s on ${(await docker(['info', '--format', '{{.OperatingSystem}}, {{.ServerVersion}}, {{.Architecture}}'])).trim()}`);
  const networks = JSON.parse(await docker(['network', 'inspect', 'bridge', `${base}-inside`, `${base}-outside`]));
  const addresses = [...networks.flatMap(({ IPAM }) => IPAM.Config.map(({ Gateway }) => Gateway)), ...Object.values(networkInterfaces()).flat().filter(({ family }) => family === 'IPv4').map(({ address }) => address)];
  const gateway = pod.spec.containers[0].env.find(({ name }) => name === 'PLOEG_API_URL').value.replace(/^http:\/\/|:8080\/?$/g, '');
  const variables = { GATEWAY: gateway, SERVICE_PORT: port, PERSON: userInfo().username, ADDRESSES: [...new Set(addresses.filter(address => address && address !== '127.0.0.1'))].join(' ') };
  const said = await docker(['exec', ...Object.entries(variables).flatMap(([name, value]) => ['--env', `${name}=${value}`]), `${base}-harness`, 'bash', '-c', read('computer-sandbox-check.sh')], { timeoutMs: 600_000 });
  const tried = said.trim().split('\n').map(line => line.split('|'));
  tried.push(['a request with the ticket reaches this computer’s own Unfold through the tunnel', 'true', String(tickets.has(true))]);
  tried.push(['a service of this computer from an ordinary container, which shows that the attempts above could have worked', 'open', await fromAnOrdinaryContainer()]);
  const wrong = tried.filter(([, expected, found]) => expected !== found);
  for (const [what, expected, found] of tried) console.log(`${expected === found ? '✓' : '✗'} ${what}: ${found}${expected === found ? '' : `, expected ${expected}`}`);
  console.log(`${tried.length - wrong.length} of ${tried.length} as they should be.`);
  process.exitCode = wrong.length ? 1 : 0;
} catch (error) {
  console.error(sandbox ? `The worker ended with: ${await endOf(sandbox, docker) || 'nothing it said'}` : 'The sandbox did not start.');
  throw error;
} finally {
  await removeSandbox(session.id, docker);
  service.closeAllConnections();
  service.close();
}
const left = (await Promise.all([['ps', '-a'], ['volume', 'ls'], ['network', 'ls']].map(args => docker([...args, '--quiet', '--filter', `label=dev.unfoldhq.computer-run=${session.id}`])))).join('').trim();
console.log(left ? `Left behind: ${left}` : 'No container, volume or network stayed behind.');
if (left) process.exitCode = 1;
