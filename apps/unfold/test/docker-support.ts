import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SandboxError } from '../extensions/claude-code/scripts/computer-sandbox.mjs';

type Json = Record<string, any>;
type Call = { args: string[]; env: Record<string, string> };
type Thing = { kind: 'container' | 'volume' | 'network'; name: string; labels: Record<string, string>; state: string; image: string; host: Json; mounts: Json[]; args: string[]; env: Record<string, string> };

/** The pod Ploeg's chart renders for a building Run on a person's own computer, from Ploeg's own golden files. */
export const computerPod = (): Json => JSON.parse(readFileSync(new URL('./fixtures/computer-run-pod.json', import.meta.url), 'utf8'));
/** The ticket of {@link computerOrder}, which only the tunnel may hold. */
export const ticket = 'ab'.repeat(32);
/** Unfold's answer to a start on a person's own computer. */
export const computerOrder = (session = '0123456789abcdef0123456789abcdef', runId = '51') => ({ run: { id: runId, workItemId: '7', role: 'implementer', round: 1 }, harness: 'openhands', model: 'glm', session: { id: session, ticket, claimBy: '2026-12-30T12:00:00Z' }, pod: computerPod(), relay: '/api/ploeg/computer' });

const valuesOf = (args: string[], option: string) => args.flatMap((word, index) => word === option ? [args[index + 1]!] : []);
/** Docker reads the computer's keychain when its settings name no registry, also when those settings are missing. */
const asksAsNobody = ({ DOCKER_CONFIG: settings = '' }: Call['env']) => {
  const file = join(settings, 'config.json');
  return Boolean(settings) && existsSync(file) && Object.keys(JSON.parse(readFileSync(file, 'utf8')).auths ?? {}).length > 0;
};
const failed = (said: string) => Object.assign(new SandboxError('docker_failed', `Docker: ${said}`), { said });

/**
 * A stand-in for Docker's command line that keeps the containers, volumes and networks it was told to make, as the real
 * one lists them. `alter` changes what a made container turns out to be, as a setting of the computer can. `signedOut`
 * is what the registry says to a pull without the sign-in that `pulls` answers.
 */
export function fakeDocker({ version = '29.5.3', system = 'linux', pulls = {}, signedOut = pulls, alter = {}, fails = () => '', log = '' }: { version?: string; system?: string; pulls?: Record<string, string>; signedOut?: Record<string, string>; alter?: Json; fails?(args: string[]): string; log?: string } = {}) {
  const calls: Call[] = [];
  const things = new Map<string, Thing>();
  const images = new Set<string>();
  const state = { running: true, log };
  const matching = (kind: Thing['kind'], args: string[]) => {
    const [, wanted = ''] = valuesOf(args, '--filter')[0]!.split(/^label=/), [key, value] = wanted.split('=') as [string, string?];
    return [...things.values()].filter(thing => thing.kind === kind && key in thing.labels && (value === undefined || thing.labels[key] === value));
  };
  const make = (kind: Thing['kind'], name: string, args: string[], env: Call['env']) => {
    if (things.has(`${kind} ${name}`)) throw failed(`${name} exists`);
    const mounts = valuesOf(args, '--mount').map(mount => { const { type, source } = Object.fromEntries(mount.split(',').map(part => part.split('='))); return { Type: type, Name: type === 'volume' ? source : '', Source: source }; });
    const host = { Privileged: args.includes('--privileged'), CapAdd: valuesOf(args, '--cap-add'), CapDrop: valuesOf(args, '--cap-drop'), SecurityOpt: valuesOf(args, '--security-opt'), NetworkMode: valuesOf(args, '--network')[0]?.replace(/^name=([^,]+).*$/, '$1') ?? 'bridge', IpcMode: 'private', ...alter };
    things.set(`${kind} ${name}`, { kind, name, labels: Object.fromEntries(valuesOf(args, '--label').map(label => { const cut = label.indexOf('='); return [label.slice(0, cut), label.slice(cut + 1)]; })), state: 'created', image: '', host, mounts, args, env });
  };
  const commands: Record<string, (args: string[], env: Call['env']) => string> = {
    info: () => JSON.stringify({ ServerVersion: version, NCPU: 8, MemTotal: 8e9, OSType: system }),
    'image inspect': args => { if (!images.has(args.at(-1)!)) throw failed('No such image'); return 'arm64\n'; },
    'context inspect': () => 'unix:///Users/ada/.docker/run/docker.sock\n',
    pull: (args, env) => { const image = args.at(-1)!, said = (asksAsNobody(env) ? signedOut : pulls)[image], refusal = args.includes('--platform') && /manifest/.test(said ?? '') ? '' : said; if (refusal) throw failed(refusal); images.add(image); return ''; },
    'network create': (args, env) => { make('network', args.at(-1)!, args, env); return ''; },
    'volume create': (args, env) => { make('volume', args.at(-1)!, args, env); return ''; },
    run: () => '',
    create: (args, env) => { make('container', valuesOf(args, '--name')[0]!, args, env); return ''; },
    start: args => { const thing = things.get(`container ${args.at(-1)}`)!; thing.state = args.includes('--attach') ? 'exited' : 'running'; return ''; },
    inspect: args => { const { host, mounts } = things.get(`container ${args.at(-1)}`)!; return JSON.stringify([{ HostConfig: host, Mounts: mounts }]); },
    ps: args => matching('container', args).map(({ name, state: standing, labels }) => args.includes('--quiet') ? name : JSON.stringify({ Names: name, State: standing, Labels: Object.entries(labels).map(pair => pair.join('=')).join(',') })).join('\n'),
    'volume ls': args => matching('volume', args).map(({ name }) => name).join('\n'),
    'network ls': args => matching('network', args).map(({ name }) => name).join('\n'),
    rm: args => { for (const name of args.slice(1)) things.delete(`container ${name}`); return ''; },
    'volume rm': args => { for (const name of args.slice(2)) things.delete(`volume ${name}`); return ''; },
    'network rm': args => { for (const name of args.slice(2)) things.delete(`network ${name}`); return ''; },
    stop: args => { things.get(`container ${args.at(-1)}`)!.state = 'exited'; return ''; },
    logs: () => state.log,
  };
  const docker = async (args: string[], { env = {} }: { env?: Record<string, string>; timeoutMs?: number; errors?: boolean } = {}): Promise<string> => {
    calls.push({ args, env });
    if (!state.running) throw new SandboxError('docker_off', 'Docker is not running. Start Docker, then try again.');
    const refusal = fails(args);
    if (refusal) throw failed(refusal);
    const command = commands[`${args[0]} ${args[1]}`] ?? commands[args[0]!];
    if (!command) throw failed(`unknown command ${args[0]}`);
    return command(args, env);
  };
  const containers = () => [...things.values()].filter(({ kind }) => kind === 'container');
  const part = (name: string) => containers().find(({ labels }) => labels['dev.unfoldhq.part'] === name)!;
  return { docker, calls, things, containers, part, state, asked: (...words: string[]) => calls.filter(({ args }) => words.every((word, index) => args[index] === word)), finish: () => { part('worker').state = 'exited'; } };
}
