import { createHash } from 'node:crypto';

type Receipt = { operation: string; fingerprint: string; epoch: number };
export type PersonalHost = { kind: 'local' | 'kubernetes'; seen: number };
export type Control = {
  holder: string;
  epoch: number;
  phase: 'active' | 'stopping' | 'restoring';
  target?: string;
  checkpoint?: string;
  expires?: number;
  receipts: Receipt[];
};

type Fields = Record<string, unknown>;
type Host = { generation: string; personal?: PersonalHost };

function refuse(): never {
  throw Object.assign(new Error('Desktop chat request refused.'), { status: 409, code: 'desktop_conflict' });
}

export function inspect(control: Control) {
  const { receipts, ...current } = control;
  return { ...current, sequence: receipts.length, grant: false };
}

export function transition(current: Control | undefined, actor: Host, hosts: Host[], data: Fields, now: number) {
  const { action, operation, epoch, checkpoint, target } = data;
  if (typeof operation !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(operation)) refuse();
  const generation = actor.generation;
  const fingerprint = createHash('sha256').update(JSON.stringify([generation, action, epoch, checkpoint, target, data.drained, data.verified, data.confirmed])).digest('hex');
  const previous = current?.receipts.find(r => r.operation === operation);
  if (previous && current) {
    if (previous.fingerprint !== fingerprint) refuse();
    return { control: current, result: { ...inspect(current), replayed: true, appliedEpoch: previous.epoch } };
  }
  const control: Control = current ? { ...current } : { holder: generation, phase: 'active', epoch: 1, receipts: [] };
  if (epoch !== control.epoch || control.receipts.length >= 4096) refuse();
  const holder = control.holder === generation;
  let grant = false;
  if (!current) {
    if (action !== 'enroll' || data.confirmed !== true) refuse();
  } else if (action === 'move') {
    if (!holder || control.phase !== 'active' || data.confirmed !== true || typeof target !== 'string' ||
      target === generation || !hosts.some(host => host.generation === target && host.personal)) refuse();
    control.phase = 'stopping';
    control.target = target;
  } else if (action === 'stopped') {
    if (!holder || control.phase !== 'stopping' || data.drained !== true ||
      typeof checkpoint !== 'string' || !/^[a-f0-9]{64}$/.test(checkpoint)) refuse();
    control.phase = 'restoring';
    control.checkpoint = checkpoint;
    control.expires = now + 15 * 60_000;
  } else if (action === 'ready' || action === 'cancel') {
    if (action === 'ready') {
      if (control.phase !== 'restoring' || control.target !== generation || data.verified !== true ||
        !control.expires || now >= control.expires || control.checkpoint !== checkpoint) refuse();
      control.holder = generation;
      grant = true;
    } else if (!holder || control.phase === 'active' || data.confirmed !== true) refuse();
    control.phase = 'active';
    control.epoch++;
    delete control.checkpoint;
    delete control.expires;
    delete control.target;
  } else refuse();
  control.receipts = [...control.receipts, { operation, fingerprint, epoch: control.epoch }];
  return { control, result: { ...inspect(control), grant, replayed: false, appliedEpoch: control.epoch } };
}
