import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

/** A refusal in words for the person: nothing runs, or what ran is gone again. */
export class SandboxError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const refuse = (code, message) => { throw new SandboxError(code, message); };

const labels = { session: 'dev.unfoldhq.computer-run', workItem: 'dev.unfoldhq.work-item', server: 'dev.unfoldhq.server', part: 'dev.unfoldhq.part' };
const oldestEngine = 28;
const stopSeconds = 90;
const workerProgram = '/usr/local/bin/ploeg-worker';
const proxyNames = ['HTTP_PROXY', 'HTTPS_PROXY', 'FTP_PROXY', 'NO_PROXY', 'ALL_PROXY'].flatMap(name => [name, name.toLowerCase()]);

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Reads a part of the pod by the fields this knows. One it does not know may open something, so then nothing starts. */
function known(value, where, used, left = []) {
  if (!isRecord(value)) refuse('unknown_pod', `This Unfold cannot read ${where} of the Run, so it starts nothing.`);
  const strange = Object.keys(value).find(key => !used.includes(key) && !left.includes(key));
  if (strange) refuse('unknown_pod', `The Run asks for ${where}.${strange}, which this version of the plugin does not know. It starts nothing it cannot close off. Update the plugin, or run the step on the cluster.`);
  return value;
}
/** @type {(text: string) => void} */
const silent = () => {};
const listOf = value => Array.isArray(value) ? value : [];
const only = (value, allowed, where) => value === undefined || allowed.includes(value) ? value : refuse('unknown_pod', `The Run asks for ${where} ${JSON.stringify(value)}, which is not allowed on your computer.`);
const matching = (value, pattern, where) => typeof value === 'string' && pattern.test(value) ? value : refuse('unknown_pod', `The Run has ${where} that this plugin cannot use.`);

const namePattern = /^[a-z0-9][a-z0-9-]{0,62}$/;
const imagePattern = /^[a-z0-9][A-Za-z0-9._:/@-]{0,511}$/;
const pathPattern = /^(?:\/[A-Za-z0-9._-]{1,128}){1,16}\/?$/;
const variablePattern = /^[A-Za-z_][A-Za-z0-9_]{0,255}$/;

function cpusOf(value) {
  const [, amount, milli] = /^([0-9]+(?:\.[0-9]+)?)(m?)$/.exec(String(value)) ?? refuse('unknown_pod', `The Run asks for ${value} processors.`);
  return Number(amount) / (milli ? 1000 : 1);
}

function bytesOf(value) {
  const [, amount, unit] = /^([0-9]+)(Ki|Mi|Gi|Ti|k|M|G|T)?$/.exec(String(value)) ?? refuse('unknown_pod', `The Run asks for ${value} memory.`);
  const units = { Ki: 2 ** 10, Mi: 2 ** 20, Gi: 2 ** 30, Ti: 2 ** 40, k: 1e3, M: 1e6, G: 1e9, T: 1e12 };
  return Number(amount) * (unit ? units[unit] : 1);
}

function variables(env, { sessionId }) {
  const fields = { 'spec.nodeName': 'own-computer', 'metadata.uid': sessionId };
  return listOf(env).map(entry => {
    const { name, value, valueFrom } = known(entry, 'a variable', ['name', 'value', 'valueFrom']);
    matching(name, variablePattern, 'a variable name');
    if (valueFrom === undefined) return [name, String(value ?? '')];
    const { fieldRef } = known(valueFrom, `the variable ${name}`, ['fieldRef']);
    const { fieldPath } = known(fieldRef, `the variable ${name}`, ['fieldPath'], ['apiVersion']);
    return [name, fields[fieldPath] ?? refuse('unknown_pod', `The Run asks for ${fieldPath}, which only a cluster knows.`)];
  });
}

/** The user a container runs as. Never root, and never with a capability: the pod may ask for less than this, not for more. */
function userOf(context, pod, name) {
  known(context, `the security of ${name}`, ['runAsUser', 'runAsGroup', 'runAsNonRoot', 'readOnlyRootFilesystem', 'allowPrivilegeEscalation', 'privileged', 'capabilities', 'seccompProfile']);
  only(context.privileged, [false], `${name} with privilege`);
  only(context.allowPrivilegeEscalation, [false], `${name} with privilege`);
  only(known(context.seccompProfile ?? {}, `the security of ${name}`, ['type']).type, ['RuntimeDefault'], `${name} with the seccomp profile`);
  if (listOf(known(context.capabilities ?? {}, `the security of ${name}`, ['drop', 'add']).add).length) refuse('unknown_pod', `The Run asks for ${name} with extra capabilities, which is not allowed on your computer.`);
  const user = context.runAsUser ?? pod.runAsUser, group = context.runAsGroup ?? pod.runAsGroup ?? 0;
  if (!Number.isSafeInteger(user) || user < 1 || !Number.isSafeInteger(group) || group < 0) refuse('unknown_pod', `The Run does not say which ordinary user ${name} runs as.`);
  return { user, group, readOnly: context.readOnlyRootFilesystem === true };
}

function containerOf(entry, pod, volumes, session) {
  const container = known(entry, 'a container', ['name', 'image', 'command', 'args', 'env', 'securityContext', 'volumeMounts', 'resources', 'restartPolicy'], ['imagePullPolicy']);
  const name = matching(container.name, namePattern, 'a container name');
  const limits = known(known(container.resources ?? {}, `the limits of ${name}`, ['limits'], ['requests']).limits ?? {}, `the limits of ${name}`, ['cpu', 'memory'], ['ephemeral-storage']);
  const mounts = listOf(container.volumeMounts).map(mount => {
    const { name: volume, mountPath, readOnly = false } = known(mount, `a mount of ${name}`, ['name', 'mountPath', 'readOnly']);
    if (!volumes.has(volume)) refuse('unknown_pod', `${name} mounts ${volume}, which the Run does not have.`);
    return { volume, path: matching(mountPath, pathPattern, 'a mount path'), readOnly: readOnly || Boolean(volumes.get(volume).image) };
  });
  return {
    name, image: matching(container.image, imagePattern, 'an image'), command: [...listOf(container.command), ...listOf(container.args)].map(String), replaces: Boolean(container.command),
    env: variables(container.env, session), mounts, stays: only(container.restartPolicy, ['Always'], `${name} with the restart policy`) === 'Always',
    ...userOf(container.securityContext ?? {}, pod, name),
    ...(limits.cpu === undefined ? {} : { cpus: cpusOf(limits.cpu) }), ...(limits.memory === undefined ? {} : { memory: bytesOf(limits.memory) }),
  };
}

function volumeOf(entry) {
  const { name, emptyDir, image } = known(entry, 'a volume', ['name', 'emptyDir', 'image']);
  matching(name, namePattern, 'a volume name');
  if (image) return [name, { image: matching(known(image, `the volume ${name}`, ['reference'], ['pullPolicy']).reference, imagePattern, 'an image') }];
  const { medium, sizeLimit } = known(emptyDir, `the volume ${name}`, ['medium', 'sizeLimit']);
  return [name, only(medium, ['', 'Memory'], `the volume ${name} on`) === 'Memory' ? { memory: sizeLimit === undefined ? 2 ** 26 : bytesOf(sizeLimit) } : {}];
}

/**
 * The pod Ploeg hands out for one Run, read by the rules for a person's own computer (Ploeg ADR-0232). Throws when it
 * asks for anything the sandbox does not know how to close off.
 */
export function readPod(pod, session) {
  const { spec } = known(pod, 'the pod', ['spec'], ['metadata']);
  known(spec, 'the pod', ['containers', 'initContainers', 'volumes', 'securityContext', 'restartPolicy', 'terminationGracePeriodSeconds', 'automountServiceAccountToken'],
    ['serviceAccountName', 'imagePullSecrets', 'nodeSelector', 'tolerations', 'affinity', 'topologySpreadConstraints', 'priorityClassName', 'runtimeClassName']);
  if (spec.automountServiceAccountToken !== false) refuse('unknown_pod', 'The Run would hold a sign-in to the cluster, so it stays there.');
  only(spec.restartPolicy, ['Never'], 'the restart policy');
  const security = known(spec.securityContext ?? {}, 'the security of the pod', ['fsGroup', 'runAsUser', 'runAsGroup', 'runAsNonRoot', 'seccompProfile']);
  only(known(security.seccompProfile ?? {}, 'the security of the pod', ['type']).type, ['RuntimeDefault'], 'the seccomp profile');
  if (security.fsGroup !== undefined && !(Number.isSafeInteger(security.fsGroup) && security.fsGroup > 0)) refuse('unknown_pod', 'The Run names no group for its files that this plugin can use.');
  const volumes = new Map(listOf(spec.volumes).map(volumeOf));
  const read = entry => containerOf(entry, security, volumes, session);
  const before = listOf(spec.initContainers).map(read), mains = listOf(spec.containers).map(read);
  if (mains.length !== 1 || mains[0].stays) refuse('unknown_pod', 'The Run has another shape than this plugin knows. Update the plugin, or run the step on the cluster.');
  const all = [...before, ...mains];
  if (new Set(all.map(({ name }) => name)).size !== all.length) refuse('unknown_pod', 'Two containers of the Run have the same name.');
  const tunnelImage = all.find(({ command }) => command[0] === workerProgram)?.image ?? refuse('unknown_pod', 'The Run names no image that can carry its connection.');
  const api = mains[0].env.find(([name]) => name === 'PLOEG_API_URL')?.[1] ?? '';
  const [, gateway] = /^http:\/\/([a-z0-9][a-z0-9.-]{0,252}):8080\/?$/.exec(api) ?? refuse('unknown_pod', 'The Run does not say where its credential gateway is, so it stays on the cluster.');
  return { before, main: mains[0], volumes, group: security.fsGroup, gateway, tunnelImage, images: [...new Set([tunnelImage, ...all.map(({ image }) => image), ...[...volumes.values()].flatMap(({ image }) => image ?? [])])], stopSeconds: Math.min(Number(spec.terminationGracePeriodSeconds) || stopSeconds, 300) };
}

const limitsOf = ({ cpus, memory }, engine) => [
  ...(cpus ? ['--cpus', String(Math.min(cpus, engine.cpus || cpus))] : []),
  ...(memory ? ['--memory', String(memory), '--memory-swap', String(memory)] : []),
];

const thisComputer = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Where the tunnel sends a request: Unfold, as the person's own plugin knows it. An Unfold on this computer has another name inside Docker. */
export function relayOf(server, path = '/api/ploeg/computer') {
  const url = new URL(matching(path, pathPattern, 'a relay path'), server), here = thisComputer.has(url.hostname);
  if (here) url.hostname = 'host.docker.internal';
  return { url: url.href, here };
}

/**
 * Every docker command that builds the sandbox of one Run, in order, and the names in it. Nothing of the computer goes
 * in: no folder, no socket, no variable, no port. The containers of the pod have one network without a way out, on which
 * only the tunnel answers, and only the tunnel holds the ticket.
 */
export function sandboxPlan({ pod, session, relay, workItemId, server, engine = { cpus: 0 }, platforms = {} }) {
  const { url: relayUrl, here } = relayOf(server, relay);
  const read = readPod(pod, { sessionId: session.id });
  const base = `unfold-${matching(String(workItemId), /^[0-9]{1,20}$/, 'a Work Item number')}-${matching(session.id, /^[0-9a-f]{16,64}$/, 'a session').slice(0, 12)}`;
  const marks = part => [[labels.session, session.id], [labels.workItem, workItemId], [labels.server, server], [labels.part, part]].flatMap(([key, value]) => ['--label', `${key}=${value}`]);
  const container = name => `${base}-${name}`, volume = name => `${base}-${name}`;
  const [inside, outside] = [`${base}-inside`, `${base}-outside`];
  const platform = image => platforms[image] ? ['--platform', platforms[image]] : [];
  const closed = ['--pull', 'never', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--security-opt', 'seccomp=builtin', '--restart', 'no', '--log-driver', 'local', '--log-opt', 'max-size=20m'];
  const quietProxy = proxyNames.flatMap(name => ['--env', `${name}=`]);
  const mountOf = ({ volume: name, path, readOnly }) => {
    const { image } = read.volumes.get(name);
    return ['--mount', image ? `type=image,source=${image},target=${path}` : `type=volume,source=${volume(name)},target=${path},volume-nocopy${readOnly ? ',readonly' : ''}`];
  };
  const program = ({ command, image, replaces }) => replaces ? ['--entrypoint', command[0], image, ...command.slice(1)] : [image, ...command];
  const made = (entry, network) => ['create', '--name', container(entry.name), ...marks(entry.name), ...closed, ...platform(entry.image), '--network', network, '--pids-limit', '4096',
    '--user', `${entry.user}:${entry.group}`, ...(read.group ? ['--group-add', String(read.group)] : []), ...(entry.readOnly ? ['--read-only'] : []), ...limitsOf(entry, engine),
    ...quietProxy, ...entry.env.flatMap(([name, value]) => ['--env', `${name}=${value}`]), ...entry.mounts.flatMap(mountOf), ...program(entry)];
  const lasting = [...read.before.filter(({ stays }) => stays), read.main], owner = lasting[0];
  const networkOf = entry => !lasting.includes(entry) ? 'none' : entry === owner ? inside : `container:${container(owner.name)}`;
  const files = [...read.volumes].filter(([, { image }]) => !image);
  const shared = files.filter(([, { memory }]) => !memory).map(([name]) => name);
  const memoryOptions = memory => ['--opt', 'type=tmpfs', '--opt', 'device=tmpfs', '--opt', `o=size=${memory},gid=${read.group ?? 0},mode=2770`];
  const run = entry => {
    const create = { args: made(entry, networkOf(entry)), container: container(entry.name) };
    if (entry === owner) create.args.splice(create.args.indexOf('--network') + 2, 0, '--dns', '127.0.0.1');
    return [create, lasting.includes(entry) ? { args: ['start', container(entry.name)] } : { args: ['start', '--attach', container(entry.name)], timeoutMs: 120_000 }];
  };
  return {
    base, images: read.images, stopSeconds: read.stopSeconds, worker: container(read.main.name), containers: [...read.before, read.main].map(({ name }) => container(name)),
    steps: [
      { args: ['network', 'create', '--internal', '--ipv6=false', '--opt', 'com.docker.network.bridge.gateway_mode_ipv4=isolated', ...marks('inside'), inside] },
      { args: ['network', 'create', '--ipv6=false', ...marks('outside'), outside] },
      ...files.map(([name, { memory }]) => ({ args: ['volume', 'create', ...marks(name), ...(memory ? memoryOptions(memory) : []), volume(name)] })),
      ...(shared.length && read.group ? [{ timeoutMs: 120_000, args: ['run', '--rm', '--name', container('files'), ...marks('files'), ...closed, ...platform(owner.image), '--cap-add', 'CHOWN', '--network', 'none', '--read-only', '--user', '0:0', '--group-add', String(read.group),
        ...quietProxy, ...shared.flatMap(name => ['--mount', `type=volume,source=${volume(name)},target=/files/${name},volume-nocopy`]), '--entrypoint', '/bin/sh', owner.image, '-c', 'chgrp "$0" "$@" && chmod 2775 "$@"', String(read.group), ...shared.map(name => `/files/${name}`)] }] : []),
      { container: container('tunnel'), tunnel: true, env: { PLOEG_TUNNEL_TICKET: session.ticket }, args: ['create', '--name', container('tunnel'), ...marks('tunnel'), ...closed, ...platform(read.tunnelImage), '--network', `name=${outside}`, '--network', `name=${inside},alias=${read.gateway}`, ...(here ? ['--add-host', 'host.docker.internal:host-gateway'] : []), '--sysctl', 'net.ipv4.ip_forward=0', '--read-only', '--user', '1000:1000', '--memory', String(2 ** 28), '--memory-swap', String(2 ** 28), '--pids-limit', '256',
        '--env', `PLOEG_TUNNEL_RELAY_URL=${relayUrl}`, '--env', 'PLOEG_TUNNEL_TICKET', '--entrypoint', workerProgram, read.tunnelImage, 'computer-tunnel'] },
      { args: ['start', container('tunnel')] },
      ...[...read.before, read.main].flatMap(run),
    ],
  };
}

/** Why a container as Docker made it is not closed off, or ''. A setting of this computer can add what nobody asked for. */
export function openingOf({ HostConfig: host = {}, Mounts: mounts = [] }, { base, tunnel = false }) {
  if (host.Privileged) return 'it has all privileges';
  if (listOf(host.CapAdd).length || !listOf(host.CapDrop).includes('ALL')) return 'it has capabilities';
  if (!listOf(host.SecurityOpt).some(option => option.startsWith('no-new-privileges'))) return 'it can gain privileges';
  if (!listOf(host.SecurityOpt).includes('seccomp=builtin') || listOf(host.SecurityOpt).some(option => /unconfined|label[:=]disable/.test(option))) return 'its system calls are not limited';
  if (listOf(host.Binds).length || listOf(host.Devices).length || listOf(host.DeviceRequests).length || Object.keys(host.PortBindings ?? {}).length) return 'it reaches a folder, a device or a port of this computer';
  if (host.PidMode || (host.IpcMode && host.IpcMode !== 'private') || host.UTSMode || host.UsernsMode === 'host') return 'it shares a part of this computer';
  const strange = mounts.find(mount => !['image', 'tmpfs'].includes(mount.Type) && !(mount.Type === 'volume' && String(mount.Name).startsWith(`${base}-`)));
  if (strange) return `it mounts ${strange.Source || strange.Name}`;
  const network = String(host.NetworkMode ?? '');
  return tunnel || network === 'none' || network === `${base}-inside` || network.startsWith('container:') ? '' : `it is on the network ${network}`;
}

const places = home => ['/usr/local/bin/docker', '/opt/homebrew/bin/docker', join(home, '.docker/bin/docker'), join(home, '.orbstack/bin/docker'), '/Applications/Docker.app/Contents/Resources/bin/docker', '/usr/bin/docker'];

/** Where Docker's command line is: `UNFOLD_DOCKER_BIN`, the first known place that has it, or the PATH. An app started from the Dock has no PATH of a shell. */
export function dockerCommand(env = process.env, exists = existsSync, home = homedir()) {
  return env.UNFOLD_DOCKER_BIN || places(home).find(exists) || 'docker';
}

/** Runs Docker's command line without a shell and answers what it printed, with `errors` also what it said on the side. `env` goes to the command itself, so a secret is never one of its arguments. */
export function dockerRun(command = dockerCommand()) {
  return (args, { env = {}, timeoutMs = 60_000, errors = false } = {}) => new Promise((resolve, reject) => {
    execFile(command, args, { env: { ...process.env, ...env }, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (!error) return resolve(errors ? `${stdout}${stderr}` : stdout);
      if (error.code === 'ENOENT') return reject(new SandboxError('no_docker', 'Docker is not on this computer. Install Docker Desktop and start it, then try again.'));
      const said = String(stderr || error.message).trim();
      if (/cannot connect to the docker daemon|docker daemon is not running|error during connect|no such host/i.test(said) && !/pull|manifest/i.test(args[0])) return reject(new SandboxError('docker_off', 'Docker is not running. Start Docker, then try again.'));
      return reject(Object.assign(new SandboxError('docker_failed', `Docker: ${said.split('\n').at(-1).slice(0, 400)}`), { said }));
    });
  });
}

/** Reads the state of Docker on this computer, and refuses one that cannot close a network off. */
async function engineOf(docker) {
  const { ServerVersion: version = '', NCPU: cpus = 0, MemTotal: memory = 0, OSType: system = '' } = JSON.parse(await docker(['info', '--format', '{{json .}}']));
  if (!version) refuse('docker_off', 'Docker is not running. Start Docker, then try again.');
  if (system !== 'linux' || Number.parseInt(version, 10) < oldestEngine) refuse('docker_old', `Docker ${version} cannot close off an agent's network. Update Docker to version ${oldestEngine} or newer.`);
  return { version, cpus, memory };
}

const refusedSignIn = error => /denied|unauthorized|authentication required|no basic auth/i.test(error.said ?? '');
const otherProcessor = error => /no matching manifest|does not match the specified platform/i.test(error.said ?? '');

/** Gets an image and answers the platform it runs as when it is not made for this processor. Then it runs as the other kind, slower. */
async function pullImage(docker, image, env) {
  const pull = (...platform) => docker(['pull', '--quiet', ...platform, image], { env, timeoutMs: 30 * 60_000 });
  try { await pull(); return ''; }
  catch (error) {
    if (!otherProcessor(error)) throw error;
    await pull('--platform', 'linux/amd64');
    return 'linux/amd64';
  }
}

/**
 * Gets an image as nobody. Docker looks in the keychain of the computer when its settings name no registry, so these name
 * one that does not exist. The address of Docker is a part of its settings too, so that goes along.
 */
async function pullSignedOut(docker, image) {
  const host = (await docker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'])).trim();
  const settings = await mkdtemp(join(tmpdir(), 'unfold-signed-out-'));
  try {
    await writeFile(join(settings, 'config.json'), JSON.stringify({ auths: { 'signed-out.invalid': {} } }));
    return await pullImage(docker, image, { DOCKER_CONFIG: settings, ...(host ? { DOCKER_HOST: host } : {}) });
  } finally { await rm(settings, { recursive: true, force: true }); }
}

/** Gets an image that is not here yet. A registry refuses a sign-in that ran out also for an image anyone may read. */
async function fetchImage(docker, image) {
  const here = await docker(['image', 'inspect', '--format', '{{.Architecture}}', image]).catch(error => error.code === 'docker_failed' ? '' : Promise.reject(error));
  if (here) return '';
  try {
    return await pullImage(docker, image, {}).catch(error => refusedSignIn(error) ? pullSignedOut(docker, image) : Promise.reject(error));
  } catch (error) {
    if (error.code !== 'docker_failed') throw error;
    const name = image.split('@')[0], [host] = name.split('/');
    if (refusedSignIn(error)) refuse('image_sign_in', `Docker may not read ${name}. Sign it in once with: docker login ${host.includes('.') ? host : ''}`.trim());
    refuse('image', `Docker could not get ${name}. ${error.message}`);
  }
}

/** The Runs that have a sandbox on this computer, each with whether its worker still works. */
export async function sandboxes(docker = dockerRun()) {
  const listed = await docker(['ps', '--all', '--filter', `label=${labels.session}`, '--format', '{{json .}}']);
  const found = new Map();
  for (const line of listed.split('\n').filter(Boolean)) {
    const { Names: name, State: state, Labels: text = '' } = JSON.parse(line);
    const of = key => text.split(',').find(label => label.startsWith(`${key}=`))?.slice(key.length + 1) ?? '';
    const session = of(labels.session), entry = found.get(session) ?? { session, workItemId: of(labels.workItem), server: of(labels.server), worker: '', running: false };
    if (of(labels.part) === 'worker') Object.assign(entry, { worker: name, running: state === 'running' });
    found.set(session, entry);
  }
  return [...found.values()];
}

/** Takes a sandbox away with everything in it. */
export async function removeSandbox(session, docker = dockerRun()) {
  const mine = `label=${labels.session}=${session}`;
  const lines = async (...args) => (await docker(args)).split('\n').filter(Boolean);
  const containers = await lines('ps', '--all', '--quiet', '--filter', mine);
  if (containers.length) await docker(['rm', '--force', '--volumes', ...containers]);
  const volumes = await lines('volume', 'ls', '--quiet', '--filter', mine);
  if (volumes.length) await docker(['volume', 'rm', '--force', ...volumes]);
  const networks = await lines('network', 'ls', '--quiet', '--filter', mine);
  if (networks.length) await docker(['network', 'rm', ...networks]);
}

/** Stops the agent of a sandbox as a cluster does, with time to tell Ploeg, and takes the sandbox away. */
export async function stopSandbox({ session, worker }, docker = dockerRun(), seconds = stopSeconds) {
  if (worker) await docker(['stop', '--time', String(seconds), worker], { timeoutMs: (seconds + 30) * 1000 }).catch(() => '');
  await removeSandbox(session, docker);
}

/** The last error in the log of a sandbox's worker, in its own words, or ''. */
export async function endOf({ worker }, docker = dockerRun()) {
  const log = worker ? await docker(['logs', '--tail', '20', worker], { errors: true }).catch(() => '') : '';
  const [, said = ''] = [...String(log).matchAll(/level=ERROR .*?\berr=("(?:[^"\\]|\\.)*"|\S+)/g)].at(-1) ?? [];
  try { return (said.startsWith('"') ? JSON.parse(said) : said).slice(0, 400); } catch { return said.slice(0, 400); }
}

/** Takes away every sandbox whose agent has finished, and answers which those were. */
export async function sweepSandboxes(docker = dockerRun()) {
  const done = (await sandboxes(docker)).filter(({ running }) => !running);
  for (const { session } of done) await removeSandbox(session, docker);
  return done;
}

/** What Docker has here and lacks for a Run, before anything starts: the images to get first. */
export async function prepareSandbox({ pod, session = { id: '0'.repeat(32) }, docker = dockerRun(), said = silent }) {
  const engine = await engineOf(docker), { images } = readPod(pod, { sessionId: session.id }), platforms = {};
  for (const [index, image] of images.entries()) {
    said(`Getting what the agent needs, ${index + 1} of ${images.length}.`);
    const platform = await fetchImage(docker, image);
    if (platform) platforms[image] = platform;
  }
  return { engine, platforms };
}

/**
 * Starts the Run of an answer to Unfold's `computer-run` in a sandbox of its own, and answers the name of the container
 * its agent's log comes from. When a step fails, nothing of it stays behind.
 */
export async function startSandbox({ order, workItemId, server, docker = dockerRun(), said = silent }) {
  const { pod, session, relay } = order;
  const { engine, platforms } = await prepareSandbox({ pod, session, docker, said });
  const plan = sandboxPlan({ pod, session, relay, workItemId, server, engine, platforms });
  said('Starting the closed containers.');
  try {
    for (const { args, env, timeoutMs, container, tunnel } of plan.steps) {
      await docker(args, { ...(env ? { env } : {}), ...(timeoutMs ? { timeoutMs } : {}) });
      if (!container) continue;
      const opening = openingOf(JSON.parse(await docker(['inspect', '--type', 'container', container]))[0], { base: plan.base, tunnel });
      if (opening) refuse('not_closed', `Docker on this computer does not close the agent off: ${opening}. Nothing was started.`);
    }
  } catch (error) {
    await removeSandbox(session.id, docker).catch(() => {});
    throw error;
  }
  return { worker: plan.worker, base: plan.base };
}

/**
 * Runs the step of a Work Item that waits for this computer. `order` asks Unfold for the Run, and is only called once
 * Docker is found ready, because asking again ends the ticket of the time before.
 */
export async function runHere({ workItemId, server, order, docker = dockerRun(), said = silent }) {
  await engineOf(docker);
  const before = (await sandboxes(docker)).filter(box => box.server === server && box.workItemId === String(workItemId));
  if (before.some(({ running }) => running)) refuse('runs_here', 'This step runs on this computer already.');
  for (const { session } of before) await removeSandbox(session, docker);
  const given = await order();
  return { ...await startSandbox({ order: given, workItemId, server, docker, said }), session: given.session.id, run: given.run, harness: given.harness, model: given.model };
}
