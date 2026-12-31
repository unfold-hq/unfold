import { takeOverOf } from './take-over-rules.js';

export * from './take-over-rules.js';

/** The Claude Code command and the plain git commands that pick up a taken-over Work Item's branch. */
export function takeOverCommands(detail) {
  const current = takeOverOf(detail);
  const branch = current?.branch || '';
  const quoted = `'${branch.replace(/'/g, `'\\''`)}'`;
  return { plugin: `/unfold:takeover ${detail.item.id}`, git: branch ? `git fetch origin ${quoted} && git switch ${quoted}` : '' };
}

/** The take-over in words for the panel's title and the two-track view, from the viewer's point of view. */
export function takeOverWords(current, viewerId) {
  const who = current.by === viewerId ? 'You' : current.by;
  if (current.state === 'yielding') return 'Waiting for the Run to stop at a safe point';
  if (current.state === 'taken_over') return `${who} took control`;
  if (current.state === 'handed_back') return `${who} handed it back to Ploeg`;
  return 'The take-over ended before the Run stopped';
}
