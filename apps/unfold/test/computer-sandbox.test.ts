import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dockerCommand, dockerRun, endOf, openingOf, readPod, relayOf, removeSandbox, runHere, sandboxes, startSandbox, stopSandbox, sweepSandboxes } from '../extensions/claude-code/scripts/computer-sandbox.mjs';
import { computerOrder, computerPod, fakeDocker, ticket } from './docker-support.ts';

type Json = Record<string, any>;
const server = 'https://unfold.example.com', workItemId = '7', base = 'unfold-7-0123456789ab';
const optionsOf = (args: string[], option: string) => args.flatMap((word, index) => word === option ? [args[index + 1]!] : []);
const code = (wanted: string, message = /./) => (error: any) => { assert.equal(error.code, wanted, String(error.message)); assert.match(error.message, message); return true; };
const changed = (change: (spec: Json) => void): Json => { const pod = computerPod(); change(pod.spec); return pod; };

test('the agent of the cluster runs without any way out but the tunnel, and only the tunnel holds the ticket', async () => {
  const engine = fakeDocker();
  const started = await startSandbox({ order: computerOrder(), workItemId, server, docker: engine.docker });
  assert.deepEqual(started, { worker: `${base}-worker`, base });
  assert.deepEqual(engine.containers().map(({ name, state }) => [name, state]), [[`${base}-tunnel`, 'running'], [`${base}-worker-bin`, 'exited'], [`${base}-harness`, 'running'], [`${base}-worker`, 'running']]);
  assert.deepEqual(['worker-bin', 'harness', 'worker', 'tunnel'].map(name => engine.part(name).host.NetworkMode), ['none', `${base}-inside`, `container:${base}-harness`, `${base}-outside`]);
  const [inside, outside] = engine.asked('network', 'create').map(({ args }) => args);
  assert.ok(inside!.includes('--internal') && inside!.includes('com.docker.network.bridge.gateway_mode_ipv4=isolated') && inside!.at(-1) === `${base}-inside`);
  assert.ok(!outside!.includes('--internal'));
  assert.ok(inside!.includes('--ipv6=false') && outside!.includes('--ipv6=false'), 'an address of the other kind would be a way out');
  for (const { name, args, env } of engine.containers()) {
    assert.deepEqual(optionsOf(args, '--cap-drop'), ['ALL'], name);
    assert.deepEqual(optionsOf(args, '--security-opt'), ['no-new-privileges', 'seccomp=builtin'], name);
    assert.ok(!/^0(:|$)/.test(optionsOf(args, '--user')[0]!), `${name} is not root`);
    assert.ok(Number(optionsOf(args, '--pids-limit')[0]) > 0, `${name} cannot fill the computer with processes`);
    assert.ok(optionsOf(args, '--mount').every(mount => mount.startsWith(`type=volume,source=${base}-`)), `${name} mounts no folder of the computer`);
    assert.ok(!args.some(word => ['--privileged', '--publish', '-p', '--volume', '-v', '--device', '--pid', '--cap-add'].includes(word)), name);
    assert.ok(!args.some(word => word.includes(ticket)), `${name} shows the ticket to nobody who lists the processes`);
    assert.deepEqual(Object.keys(env), name.endsWith('-tunnel') ? ['PLOEG_TUNNEL_TICKET'] : [], name);
  }
  assert.ok(optionsOf(engine.part('tunnel').args, '--env').includes('PLOEG_TUNNEL_RELAY_URL=https://unfold.example.com/api/ploeg/computer'));
  assert.deepEqual(optionsOf(engine.part('harness').args, '--dns'), ['127.0.0.1']);
  assert.ok(optionsOf(engine.part('tunnel').args, '--network').includes(`name=${base}-inside,alias=ploeg-credential-gateway.ploeg-workers.svc`));
});

test('a proxy or a variable of the computer does not reach the agent', async () => {
  const engine = fakeDocker();
  await startSandbox({ order: computerOrder(), workItemId, server, docker: engine.docker });
  const worker = optionsOf(engine.part('worker').args, '--env');
  assert.ok(worker.includes('HTTPS_PROXY=') && worker.includes('https_proxy='));
  assert.ok(worker.every(entry => entry.includes('=')), 'a name without a value would copy the computer’s own');
  assert.ok(worker.includes('NODE_NAME=own-computer') && worker.includes('POD_UID=0123456789abcdef0123456789abcdef'));
});

for (const [asks, pod] of Object.entries({
  'a folder of the computer': changed(spec => { spec.volumes[0] = { name: 'worker-bin', hostPath: { path: '/' } }; }),
  'a secret of the cluster': changed(spec => { spec.volumes[0] = { name: 'worker-bin', secret: { secretName: 'x' } }; }),
  'the network of the computer': changed(spec => { spec.hostNetwork = true; }),
  'the processes of the computer': changed(spec => { spec.hostPID = true; }),
  'all privileges': changed(spec => { spec.containers[0].securityContext.privileged = true; }),
  'more privileges later': changed(spec => { spec.containers[0].securityContext.allowPrivilegeEscalation = true; }),
  'a capability': changed(spec => { spec.initContainers[1].securityContext.capabilities.add = ['NET_ADMIN']; }),
  'every system call': changed(spec => { spec.securityContext.seccompProfile.type = 'Unconfined'; }),
  'root': changed(spec => { spec.containers[0].securityContext.runAsUser = 0; }),
  'a port': changed(spec => { spec.containers[0].ports = [{ containerPort: 80, hostPort: 80 }]; }),
  'a device': changed(spec => { spec.containers[0].volumeDevices = [{ name: 'disk', devicePath: '/dev/sda' }]; }),
  'a secret in a variable': changed(spec => { spec.containers[0].env.push({ name: 'KEY', valueFrom: { secretKeyRef: { name: 'x', key: 'y' } } }); }),
  'a sign-in to the cluster': changed(spec => { delete spec.automountServiceAccountToken; }),
  'a second main container': changed(spec => { spec.containers.push({ ...spec.containers[0], name: 'other' }); }),
  'an option for Docker as its image': changed(spec => { spec.containers[0].image = '--privileged'; }),
  'a host for a name': changed(spec => { spec.hostAliases = [{ ip: '10.0.0.1', hostnames: ['forge'] }]; }),
  'something nobody knows yet': changed(spec => { spec.newField = {}; }),
})) test(`a Run that asks for ${asks} starts nothing`, async () => {
  const engine = fakeDocker();
  assert.throws(() => readPod(pod, { sessionId: 'x' }), code('unknown_pod'));
  await assert.rejects(startSandbox({ order: { ...computerOrder(), pod }, workItemId, server, docker: engine.docker }), code('unknown_pod'));
  assert.equal(engine.things.size, 0);
});

test('a computer whose Docker opens a container by itself runs nothing, and nothing stays behind', async () => {
  for (const alter of [{ Privileged: true }, { SecurityOpt: ['no-new-privileges', 'seccomp=unconfined'] }, { Binds: ['/Users:/Users'] }, { NetworkMode: 'host' }, { PidMode: 'host' }, { CapAdd: ['SYS_ADMIN'] }, { Devices: [{}] }]) {
    const engine = fakeDocker({ alter });
    await assert.rejects(startSandbox({ order: computerOrder(), workItemId, server, docker: engine.docker }), alter.NetworkMode ? code('not_closed', /network host/) : code('not_closed'), JSON.stringify(alter));
    assert.deepEqual([engine.things.size, engine.asked('start').filter(({ args }) => args.at(-1)!.endsWith('-worker')).length], [0, 0]);
  }
  assert.equal(openingOf({ HostConfig: { CapDrop: ['ALL'], SecurityOpt: ['no-new-privileges', 'seccomp=builtin'], NetworkMode: 'none' }, Mounts: [{ Type: 'bind', Source: '/Users/ada' }] } as never, { base }), 'it mounts /Users/ada');
});

test('a step that fails halfway leaves no container, volume or network', async () => {
  const engine = fakeDocker({ fails: args => args[0] === 'start' && args.at(-1)!.endsWith('-harness') ? 'no space left on device' : '' });
  await assert.rejects(startSandbox({ order: computerOrder(), workItemId, server, docker: engine.docker }), code('docker_failed', /no space left/));
  assert.equal(engine.things.size, 0);
});

test('an image that is not made for this processor runs as the other kind, and one that needs a sign-in says so', async () => {
  const image = computerPod().spec.initContainers[1].image as string;
  const engine = fakeDocker({ pulls: { [image]: 'no matching manifest for linux/arm64/v8 in the manifest list entries' } });
  const said: string[] = [];
  await startSandbox({ order: computerOrder(), workItemId, server, docker: engine.docker, said: text => said.push(text) });
  assert.deepEqual(['harness', 'worker'].map(name => optionsOf(engine.part(name).args, '--platform')), [['linux/amd64'], []]);
  assert.deepEqual(said, ['Getting what the agent needs, 1 of 2.', 'Getting what the agent needs, 2 of 2.', 'Starting the closed containers.']);
  const closed = fakeDocker({ pulls: { [image]: 'pull access denied, repository does not exist or may require authentication' } });
  await assert.rejects(startSandbox({ order: computerOrder(), workItemId, server, docker: closed.docker }), code('image_sign_in', /docker login registry\.example$/));
});

test('a sign-in the registry no longer takes does not stand in the way of an image anyone may read', async () => {
  const image = computerPod().spec.initContainers[1].image as string;
  const engine = fakeDocker({ pulls: { [image]: 'error from registry: denied' }, signedOut: { [image]: 'no matching manifest for linux/arm64/v8 in the manifest list entries' } });
  await startSandbox({ order: computerOrder(), workItemId, server, docker: engine.docker });
  assert.deepEqual(optionsOf(engine.part('harness').args, '--platform'), ['linux/amd64']);
  const pulls = engine.asked('pull').filter(({ args }) => args.at(-1) === image).map(({ env }) => env);
  assert.deepEqual(pulls.map(({ DOCKER_HOST: host = '' }) => host), ['', 'unix:///Users/ada/.docker/run/docker.sock', 'unix:///Users/ada/.docker/run/docker.sock']);
  assert.ok(pulls[1]!.DOCKER_CONFIG && !existsSync(pulls[1]!.DOCKER_CONFIG), 'the settings made for it are gone again');
  const gone = fakeDocker({ pulls: { [image]: 'error from registry: denied' }, signedOut: { [image]: 'dial tcp: lookup registry.example: i/o timeout' } });
  await assert.rejects(startSandbox({ order: computerOrder(), workItemId, server, docker: gone.docker }), code('image', /i\/o timeout/));
});

test('Unfold is asked for the Run only when Docker is ready, and one Run at a time runs here for a Work Item', async () => {
  let asked = 0;
  const order = async () => { asked += 1; return computerOrder(String(asked).repeat(32)); };
  const start = (docker: ReturnType<typeof fakeDocker>['docker']) => runHere({ workItemId, server, order, docker });
  const off = fakeDocker();
  off.state.running = false;
  await assert.rejects(start(off.docker), code('docker_off'));
  await assert.rejects(start(fakeDocker({ version: '27.4.0' }).docker), code('docker_old', /version 28 or newer/));
  await assert.rejects(start(fakeDocker({ system: 'windows' }).docker), code('docker_old'));
  assert.equal(asked, 0);
  const engine = fakeDocker();
  assert.equal((await start(engine.docker)).run.id, '51');
  await assert.rejects(start(engine.docker), code('runs_here'));
  assert.equal(asked, 1);
  engine.finish();
  await start(engine.docker);
  assert.deepEqual((await sandboxes(engine.docker)).map(({ session, running }) => [session, running]), [['2'.repeat(32), true]]);
});

test('a stopped agent gets time to tell Ploeg, and its sandbox is gone afterwards', async () => {
  const engine = fakeDocker();
  await startSandbox({ order: computerOrder(), workItemId, server, docker: engine.docker });
  const [box] = await sandboxes(engine.docker);
  assert.deepEqual(box, { session: '0123456789abcdef0123456789abcdef', workItemId, server, worker: `${base}-worker`, running: true });
  await stopSandbox(box!, engine.docker);
  assert.deepEqual(engine.asked('stop').map(({ args }) => args), [['stop', '--time', '90', `${base}-worker`]]);
  assert.equal(engine.things.size, 0);
});

test('only what finished is taken away, and only what this program made', async () => {
  const engine = fakeDocker();
  await startSandbox({ order: computerOrder('1'.repeat(32)), workItemId, server, docker: engine.docker });
  engine.finish();
  await startSandbox({ order: computerOrder('2'.repeat(32)), workItemId: '8', server, docker: engine.docker });
  engine.things.set('volume mine', { kind: 'volume', name: 'mine', labels: {}, state: '', image: '', host: {}, mounts: [], args: [], env: {} });
  assert.deepEqual((await sweepSandboxes(engine.docker)).map(box => box.workItemId), ['7']);
  assert.deepEqual((await sandboxes(engine.docker)).map(box => box.workItemId), ['8']);
  await removeSandbox('2'.repeat(32), engine.docker);
  assert.deepEqual([...engine.things.keys()], ['volume mine']);
});

test('the last error of a worker is said in its own words', async () => {
  const said = (log: string) => endOf({ worker: 'w' }, fakeDocker({ log }).docker);
  assert.equal(await said('time=1 level=INFO msg=claiming\ntime=2 level=ERROR msg="ploeg-worker exiting" err="claim: no route to \\"gateway\\""\n'), 'claim: no route to "gateway"');
  assert.equal(await said('time=2 level=ERROR msg=x err=EOF'), 'EOF');
  assert.equal(await said('all is well'), '');
});

test('an Unfold on this computer has another name inside Docker', () => {
  assert.deepEqual(relayOf('http://localhost:4080'), { url: 'http://host.docker.internal:4080/api/ploeg/computer', here: true });
  assert.deepEqual(relayOf('https://unfold.example.com'), { url: 'https://unfold.example.com/api/ploeg/computer', here: false });
  assert.throws(() => relayOf('https://unfold.example.com', '//evil.example/x'), code('unknown_pod'));
});

test('Docker is found where an app from the Dock would miss it, and a computer without it is told so', async () => {
  assert.equal(dockerCommand({ UNFOLD_DOCKER_BIN: '/opt/docker' }), '/opt/docker');
  assert.equal(dockerCommand({}, path => path === '/Users/ada/.orbstack/bin/docker', '/Users/ada'), '/Users/ada/.orbstack/bin/docker');
  assert.equal(dockerCommand({}, () => false), 'docker');
  await assert.rejects(dockerRun('/nowhere/docker')(['info']), code('no_docker', /Install Docker Desktop/));
});
