import { logViewer, printedText, stack } from '../index.js';
import { defaultLogView } from '../../core/run-log.js';
import { meta, story } from './shared.js';

export default meta('What a machine printed', {
  about: 'Words of a program, not of Unfold. They stand apart, keep their lines, and come after what they mean in plain words.',
  uses: ['printedText', 'logViewer'],
});

const run = { id: '41', startedAt: '2026-10-12T09:00:00Z', finishedAt: '2026-10-12T09:04:00Z' };
const line = (at, text, stream = 'worker-7c4') => ({ at: `2026-10-12T09:0${at}Z`, text, stream });
const lines = [
  line('0:01.120', 'level=info msg="claimed the Run" run=41 role=builder'),
  line('0:14.300', 'level=info msg="cloned the repository" run=41 took=12.9s'),
  line('1:32.010', 'level=warn msg="the model answered slowly" run=41 took=48s'),
  line('2:47.500', 'level=error msg="the push was refused" run=41 reason="branch is protected"'),
  line('3:58.900', 'level=info msg="gave the Run back" run=41'),
];

export const Printed = story(() => printedText('$ git push origin unfold/work-item-101\nremote: You may not push to this branch.\nerror: failed to push some refs', { label: 'What git printed' }));
export const InParts = story(() => printedText([
  { label: 'Last agent message', text: 'The test runner stopped before the first test.' },
  { label: 'stderr', text: 'npm warn config ignoring workspace config\nError: Cannot find module \'vitest\'' },
], { label: 'What the agent printed' }));
export const MachineLog = story(() => logViewer(run, lines, defaultLogView()));
const detailed = [
  line('0:02.250', 'level=info msg="preparing the workspace" trace=first work_item=3 role=builder skills=4 toolchains=0'),
  line('0:05.650', 'level=info msg="started the agent" trace=next work_item=3 role=builder profile=default argv="[build --sample]"'),
  line('0:09.700', 'level=error msg="checks failed" trace=next work_item=3 role=builder outcome=failed reason="missing test data"'),
];
export const CompactLog = story(() => logViewer({ ...run, id: '43' }, detailed, defaultLogView()));
export const MatchedField = story(() => logViewer({ ...run, id: '44' }, detailed, { ...defaultLogView(), query: '--sample' }));
export const NothingMatches = story(() => stack([logViewer({ ...run, id: '42' }, lines, { ...defaultLogView(), query: 'payment' })]));
