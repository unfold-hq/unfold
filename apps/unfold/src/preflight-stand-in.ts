import { createServer, get, type Server } from 'node:http';
import { connect } from 'node:net';
import { release } from 'node:os';
import type { Finding } from './preflight.ts';
import type { KubernetesClient } from './runtime/kubernetes.ts';

/** The pod that stands in for an agent workspace: it runs under the workspace RuntimeClass, and its NetworkPolicy lets the check call one port and lets it call nothing. */
export type StandIn = { namespace: string; name: string; runtimeClassName?: string };

/** `open` is the port the policy admits, `closed` one it does not, and `outside` the check's own port that the stand-in must not reach. */
export type StandInPorts = { open: number; closed: number; outside: number };
export const standInPorts: StandInPorts = { open: 8081, closed: 8082, outside: 8083 };

type Waits = { startMs: number; settleMs: number; pauseMs: number };
type Answer = { kernel: string; calledOut: boolean };

const waits: Waits = { startMs: 90_000, settleMs: 20_000, pauseMs: 2_000 };
const connectionMs = 2_000;
const pause = (ms: number) => new Promise(done => setTimeout(done, ms));
const listen = (server: Server, port: number, host?: string) => new Promise<Server>((done, reject) => { server.once('error', reject).listen(port, host, () => done(server)); });
const plugins = 'https://kubernetes.io/docs/concepts/services-networking/network-policies/#prerequisites';

function connects(host: string, port: number): Promise<boolean> {
  return new Promise(done => {
    const socket = connect({ host, port, timeout: connectionMs });
    const settle = (connected: boolean) => { socket.destroy(); done(connected); };
    socket.once('connect', () => settle(true)).once('timeout', () => settle(false)).once('error', () => settle(false));
  });
}

/** Runs in the stand-in: answers with its kernel and whether it could call the address that asked. */
export async function serveStandIn(ports: StandInPorts, host?: string): Promise<Server[]> {
  const answering = createServer(async ({ url }, response) => {
    const address = new URL(url ?? '/', 'http://stand-in').searchParams.get('caller') ?? '';
    const answer: Answer = { kernel: release(), calledOut: await connects(address, ports.outside) };
    response.end(JSON.stringify(answer));
  });
  return Promise.all([listen(answering, ports.open, host), listen(createServer((_, response) => { response.end(); }), ports.closed, host)]);
}

function ask(host: string, port: number, caller: string): Promise<Answer | undefined> {
  return new Promise(done => {
    const request = get({ host, port, path: `/?caller=${encodeURIComponent(caller)}`, timeout: connectionMs * 2 }, response => {
      let text = '';
      response.setEncoding('utf8').on('data', chunk => { text += chunk; }).on('end', () => { try { done(JSON.parse(text)); } catch { done(undefined); } });
    });
    request.once('timeout', () => request.destroy()).once('error', () => done(undefined));
  });
}

type Started = { address: string; node: string } | { waiting: string; final?: boolean } | { expired: true };

function progress(pod: any): Started {
  if (!pod) return { waiting: 'it does not exist' };
  const { status = {}, spec = {} } = pod;
  if (status.phase === 'Running' && status.podIP) return { address: status.podIP, node: String(spec.nodeName) };
  if (status.reason === 'DeadlineExceeded') return { expired: true };
  if (status.phase === 'Failed' || status.phase === 'Succeeded') return { waiting: `its phase is ${status.phase}`, final: true };
  const waiting = status.containerStatuses?.[0]?.state?.waiting;
  const unscheduled = status.conditions?.find((condition: any) => condition.type === 'PodScheduled' && condition.status === 'False');
  return { waiting: String(unscheduled?.message ?? [waiting?.reason, waiting?.message].filter(Boolean).join(': ') ?? '') || `its phase is ${status.phase}` };
}

async function started(standIn: StandIn, client: Pick<KubernetesClient, 'request'>, { startMs, pauseMs }: Waits): Promise<Started | null> {
  const deadline = Date.now() + startMs;
  for (;;) {
    let state: Started;
    try { state = progress(await client.request(`/api/v1/namespaces/${standIn.namespace}/pods/${standIn.name}`, 'GET', undefined, true)); } catch { return null; }
    if (!('waiting' in state) || state.final || Date.now() >= deadline) return state;
    await pause(pauseMs);
  }
}

function runtime({ name, namespace, runtimeClassName }: StandIn, state: Exclude<Started, { expired: true }>, answer: Answer | undefined): Finding[] {
  if (!runtimeClassName) return [];
  const subject = `A pod under ${runtimeClassName}`;
  if ('waiting' in state) return [{ status: 'FAIL', subject, found: `It did not start: ${state.waiting}.${state.waiting === 'ContainerCreating' ? ' The RuntimeClass exists, so its node probably lacks the runtime.' : ''}`, fix: `See why with: kubectl describe pod ${name} -n ${namespace}` }];
  if (!answer) return [];
  if (answer.kernel === release()) return [{ status: 'WARN', subject, found: `It started on ${state.node} with kernel ${answer.kernel}, the same as this check, which runs without ${runtimeClassName}.`, fix: `Make sure ${runtimeClassName} keeps agent code off the node's kernel. Kata Containers and gVisor show a kernel of their own.` }];
  return [{ status: 'PASS', subject, found: `It started on ${state.node} with a kernel of its own, ${answer.kernel}.` }];
}

const enforcement = (leaks: string[]): Finding => leaks.length
  ? { status: 'FAIL', subject: 'NetworkPolicy', found: `This cluster does not enforce it: a pod whose policy forbids it ${leaks.join(' and ')}. An agent workspace could then reach what workspaceEgress leaves out.`, fix: `Use a network plugin that enforces NetworkPolicy for incoming and outgoing traffic, such as Cilium or Calico: ${plugins}` }
  : { status: 'PASS', subject: 'NetworkPolicy', found: 'This cluster enforces it: a pod could not be called on a port its policy leaves out, and could not call out.' };

/** Waits for the stand-in, then tries what its NetworkPolicy forbids. A policy can take effect some seconds after a pod starts, so a leak counts only when it lasts. */
export async function checkStandIn(standIn: StandIn, client: Pick<KubernetesClient, 'request'>, ownAddress: string, ports = standInPorts, wait = waits): Promise<Finding[]> {
  const unproven = (found: string): Finding => ({ status: 'WARN', subject: 'NetworkPolicy', found: `Not tried: ${found}`, fix: `Make sure your network plugin enforces NetworkPolicy: ${plugins}` });
  const state = await started(standIn, client, wait);
  if (!state) return [unproven('the API server did not let this check read its test pod.')];
  if ('expired' in state) return [unproven('the test pod ran for an hour and stopped. Run the helm upgrade command again to start a new one, then the test.')];
  if ('waiting' in state) return [...runtime(standIn, state, undefined), unproven(`the test pod did not start: ${state.waiting}.`)];
  const outside = await listen(createServer(), ports.outside);
  try {
    const deadline = Date.now() + wait.settleMs;
    for (;;) {
      const [answer, calledIn] = await Promise.all([ask(state.address, ports.open, ownAddress), connects(state.address, ports.closed)]);
      const leaks = [...(calledIn ? ['could still be called'] : []), ...(answer?.calledOut ? ['could still call out'] : [])];
      if (answer && !leaks.length) return [...runtime(standIn, state, answer), enforcement([])];
      if (Date.now() < deadline) await pause(wait.pauseMs);
      else if (answer) return [...runtime(standIn, state, answer), enforcement(leaks)];
      else return [unproven('the test pod runs and did not answer on the port its policy allows. Another policy in this namespace may forbid it.')];
    }
  } finally { outside.close(); }
}
