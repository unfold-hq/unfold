import type { PloegState } from './ploeg.ts';

/** When somebody chose a version of a task to go on with, and who, as Ploeg recorded it (Ploeg ADR-0233). */
export type VersionChoice = { at: string; by: string };
/**
 * Ploeg's answer to the choice of the version a task goes on with. `insteadOf` is the version people went on with
 * before, null when it was this one. `pullRequest.ready` is false while the forge still shows it as a draft.
 */
export type VersionChosen = { workItemId: string; state: PloegState; insteadOf: string | null; pullRequest: { url: string; number: number | null; ready: boolean }; commandId: string; replayed: boolean };

/** Why Ploeg refuses a choice, by its code. */
export const choiceRefusals: Readonly<Record<string, string>> = {
  nothing_to_choose: 'One agent builds this task, so there is nothing to choose.',
  version_without_pull_request: 'This version has no pull request yet. Choose it once it has one.',
  version_merged: 'A version of this task is merged already, so the choice is made.',
  version_taken_back: 'Somebody took this task back from Ploeg. Assign it to the Team again to go on with it.',
  choice_replaced: 'Somebody chose another version since. Refresh to see which one.',
  command_conflict: 'Ploeg already took the choice of another version under this command. Refresh to see which one.',
  operator_owned: 'A session of an earlier Unfold ran this Work Item, so it has no versions.',
};
const older = 'This Ploeg version cannot go on with one version before it is merged. Merge the pull request you want on the forge, and Ploeg closes the others.';

/** Ploeg's refusal of a choice in plain words; null for an answer without words of its own. A Ploeg without the route answers 404 or 405 with no code. */
export function choiceRefused(status: number, code: string): { status: number; code: string; message: string } | null {
  if (code === 'pull_request_not_open') return { status: 502, code: 'version_not_opened', message: 'The forge did not let Ploeg open the pull request of this version again, so nothing changed. Look at it on the forge, then try once more.' };
  if (Object.hasOwn(choiceRefusals, code)) return { status, code, message: choiceRefusals[code] };
  return status === 404 && !code || status === 405 ? { status: 501, code: 'ploeg_choice_unsupported', message: older } : null;
}

const text = (value: unknown, most: number): string => typeof value === 'string' && value.length <= most && !value.includes('\0') ? value : '';

/** Reads who chose a version and when; null for a version nobody chose. */
export function versionChoice({ chosenAt, chosenBy }: Record<string, unknown>): VersionChoice | null {
  const at = text(chosenAt, 64), by = text(chosenBy, 256);
  return by && Number.isFinite(Date.parse(at)) ? { at, by } : null;
}

/** Reads the pull request people go on with after a choice. */
export function chosenPullRequest(value: unknown): VersionChosen['pullRequest'] {
  const { url, number, ready } = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const address = text(url, 2048);
  return { url: /^https?:\/\//.test(address) ? address : '', number: Number.isSafeInteger(number) && (number as number) > 0 ? number as number : null, ready: ready === true };
}
