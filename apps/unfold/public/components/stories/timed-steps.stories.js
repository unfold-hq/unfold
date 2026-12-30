import { harnessMark, modelMark } from '../../core/harnesses.js';
import { timedSteps } from '../timed-steps.js';

const start = Date.parse('2026-12-30T09:12:04Z');
const minute = 60;
const parts = [{ mark: harnessMark('acp/opencode'), name: 'OpenCode' }, { mark: modelMark('local-medium'), name: 'Qwen 3.6 35B' }];
const other = [{ mark: harnessMark('claude-code'), name: 'Claude Code' }, { mark: modelMark('claude-sonnet-5-6'), name: 'Claude Sonnet 5.6' }];
const at = (from, seconds) => ({ startedAt: start + from * 1000, endedAt: start + (from + seconds) * 1000, seconds });
const running = (from, seconds) => ({ startedAt: start + from * 1000, endedAt: null, seconds });
const never = { startedAt: null, endedAt: null, seconds: null };
const press = (id, open) => ({ id: `story-step-${id}`, action: 'story', data: { id }, open, controls: 'story-opened' });

const waited = { id: 'waiting', kind: 'wait', label: 'Waiting', status: 'done', ...at(0, 40) };
const built = { id: 'a', kind: 'agent', label: 'Builder', status: 'done', parts, note: 'Opened the pull request', opens: press('a', false), ...at(40, 21 * minute) };
const read = { id: 'b', kind: 'agent', label: 'Reviewer', status: 'attention', parts: other, note: 'Asked for changes', opens: press('b', false), ...at(1300, 4 * minute) };
const repairs = { id: 'c', kind: 'agent', label: 'Builder', by: 'Careful builder', status: 'current', parts, note: 'Works on the code', opens: press('c', true), ...running(1540, 6 * minute) };
const review = { id: 'review', kind: 'review', label: 'Your review', person: true };
const merged = { id: 'merged', kind: 'merged', label: 'Merged' };
const ahead = [{ ...review, status: 'ahead', ...never }, { ...merged, status: 'ahead', ...never }];

export default {
  title: 'Components/Timed steps',
  render: ({ steps, seconds = 1900, compact = false }) => timedSteps(steps, { label: 'Steps', now: start + seconds * 1000, compact }),
  args: { steps: [waited, built, read, repairs, ...ahead] },
  argTypes: {},
  parameters: { layout: 'padded', frame: 'panel' },
};

export const AtWork = {};
export const YourTurn = { args: { steps: [waited, built, { ...read, status: 'done', note: 'Approved it' }, { ...review, status: 'current', ...running(1540, 3 * 3600) }, { ...merged, status: 'ahead', ...never }], seconds: 1540 + 3 * 3600 } };
export const Finished = { args: { steps: [waited, built, { ...read, status: 'done', note: 'Approved it' }, { ...review, status: 'done', ...at(1540, 900) }, { ...merged, status: 'done', note: 'Live in production', startedAt: null, endedAt: start + 2440 * 1000, seconds: null }] } };
export const Stopped = { args: { steps: [waited, { ...built, status: 'failed', note: 'The budget ran out', tries: 2 }, { id: 'stopped', kind: 'stopped', label: 'Needs you', status: 'stopped', person: true, ...running(1300, 600) }, ...ahead] } };
export const ManyAgents = { args: { steps: [{ id: 'earlier', kind: 'earlier', label: '3 earlier agents', status: 'done', folded: [built, { ...read, id: 'e', by: 'Strict reader', opens: press('e', false) }, { ...built, id: 'd', opens: press('d', false) }], ...at(0, 50 * minute) }, { ...read, ...at(3000, 4 * minute) }, { ...repairs, ...running(3240, 90) }, ...ahead], seconds: 3330 } };
export const EarlierAttempt = { args: { steps: [waited, built, read], compact: true } };
export const NothingKnown = { args: { steps: [{ ...waited, status: 'current', note: 'For a worker', ...running(0, 12) }, { id: 'agents', kind: 'agents', label: 'Agents', status: 'ahead', ...never }, ...ahead], seconds: 12 } };
