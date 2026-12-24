import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { release } from 'node:os';
import type { Finding } from '../src/preflight.ts';
import { checkStandIn, serveStandIn, type StandInPorts } from '../src/preflight-stand-in.ts';

const local = '127.0.0.1';
const wait = { startMs: 60, settleMs: 60, pauseMs: 5 };
const standIn = { namespace: 'unfold', name: 'check-workspace-1', runtimeClassName: 'kata' };
const running = { status: { phase: 'Running', podIP: local }, spec: { nodeName: 'one' } };
const freePorts = async (count: number) => {
  const servers = await Promise.all(Array.from({ length: count }, async () => { const server = createServer(); await new Promise<void>(done => server.listen(0, local, done)); return server; }));
  const ports = servers.map(server => (server.address() as AddressInfo).port);
  await Promise.all(servers.map(server => new Promise(done => server.close(done))));
  return ports;
};
const serve = async (context: TestContext, ports: StandInPorts) => {
  const servers = await serveStandIn(ports, local);
  context.after(() => { for (const server of servers) server.close(); });
};
const answering = async (context: TestContext, port: number, answer: object) => {
  const server = createServer((_, response) => { response.end(JSON.stringify(answer)); });
  await new Promise<void>(done => server.listen(port, local, done));
  context.after(() => server.close());
};
const check = (ports: StandInPorts, pods: unknown[] = [running], subject = standIn) => {
  let read = 0;
  const client = { request: async (path: string) => { assert.equal(path, '/api/v1/namespaces/unfold/pods/check-workspace-1'); const pod = pods[Math.min(read++, pods.length - 1)]; if (pod === 'refused') throw new Error('forbidden'); return pod; } };
  return checkStandIn(subject, client, local, ports, wait);
};
const line = (finding: Finding | undefined) => `${finding?.status} ${finding?.subject}: ${finding?.found}`;

test('where nothing enforces the policy, both directions are named', async context => {
  const [open, closed, outside] = await freePorts(3);
  await serve(context, { open, closed, outside });
  const [runtime, network] = await check({ open, closed, outside });
  assert.match(line(runtime), /^WARN A pod under kata: It started on one with kernel .*, the same as this check/);
  assert.match(line(network), /^FAIL NetworkPolicy: .*could still be called and could still call out/);
  assert.match(network.fix ?? '', /Cilium or Calico/);
});

test('one direction left open is still a failure', async context => {
  const [open, closed, outside, elsewhere] = await freePorts(4);
  await serve(context, { open, closed, outside: elsewhere });
  const [, network] = await check({ open, closed, outside });
  assert.match(line(network), /^FAIL NetworkPolicy: .*forbids it could still be called\./);
});

test('a pod under its own kernel that can neither be called nor call out passes', async context => {
  const [open, closed, outside] = await freePorts(3);
  await answering(context, open, { kernel: '4.4.0', calledOut: false });
  assert.deepEqual((await check({ open, closed, outside })).map(line), [
    'PASS A pod under kata: It started on one with a kernel of its own, 4.4.0.',
    'PASS NetworkPolicy: This cluster enforces it: a pod could not be called on a port its policy leaves out, and could not call out.',
  ]);
  assert.equal((await check({ open, closed, outside }, [running], { namespace: 'unfold', name: 'check-workspace-1' } as typeof standIn)).length, 1, 'without a RuntimeClass only the network is tried');
});

test('a policy that takes effect late is not a leak', async context => {
  const [open, closed, outside] = await freePorts(3);
  await answering(context, open, { kernel: release(), calledOut: false });
  const late = createServer();
  await new Promise<void>(done => late.listen(closed, local, done));
  setTimeout(() => late.close(), 20);
  assert.equal((await check({ open, closed, outside })).at(-1)?.status, 'PASS');
});

test('a pod that never starts says why, and proves nothing about the network', async () => {
  const [open, closed, outside] = await freePorts(3);
  const waiting = (waiting: object) => ({ status: { phase: 'Pending', containerStatuses: [{ state: { waiting } }] } });
  const [runtime, network] = await check({ open, closed, outside }, [waiting({ reason: 'ContainerCreating' })]);
  assert.match(line(runtime), /^FAIL A pod under kata: It did not start: ContainerCreating\. .*probably lacks the runtime/);
  assert.equal(runtime.fix, 'See why with: kubectl describe pod check-workspace-1 -n unfold');
  assert.match(line(network), /^WARN NetworkPolicy: Not tried: the test pod did not start: ContainerCreating\.$/);
  assert.match(line((await check({ open, closed, outside }, [waiting({ reason: 'ImagePullBackOff', message: 'not found' })]))[0]), /ImagePullBackOff: not found\.$/);
  assert.match(line((await check({ open, closed, outside }, [{ status: { phase: 'Pending', conditions: [{ type: 'PodScheduled', status: 'False', message: '0/1 nodes are available' }] } }]))[0]), /0\/1 nodes are available/);
  assert.match(line((await check({ open, closed, outside }, [{ status: { phase: 'Failed' } }]))[0]), /its phase is Failed/);
  assert.match(line((await check({ open, closed, outside }, [undefined]))[0]), /it does not exist/);
  assert.deepEqual((await check({ open, closed, outside }, [{ status: { phase: 'Failed', reason: 'DeadlineExceeded' } }])).map(line), ['WARN NetworkPolicy: Not tried: the test pod ran for an hour and stopped. Run the helm upgrade command again to start a new one, then the test.']);
});

test('a pod that starts late is waited for; one nobody may read or that never answers is a warning', async context => {
  const [open, closed, outside] = await freePorts(3);
  assert.deepEqual((await check({ open, closed, outside })).map(line), ['WARN NetworkPolicy: Not tried: the test pod runs and did not answer on the port its policy allows. Another policy in this namespace may forbid it.']);
  assert.match(line((await check({ open, closed, outside }, ['refused']))[0]), /^WARN NetworkPolicy: Not tried: the API server did not let/);
  await answering(context, open, { kernel: '4.4.0', calledOut: false });
  assert.equal((await check({ open, closed, outside }, [undefined, { status: { phase: 'Pending' } }, running])).at(-1)?.status, 'PASS');
});
