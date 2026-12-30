import { randomUUID } from 'node:crypto';
import { offersOwnWork, ownWorkOf, ownWorkStage, ownWorkWords } from '../shared/public/core/own-work.js';
import { startRequestId } from '../shared/public/core/start-request.js';
import { quoted } from '../shared/src/action-text.ts';
import { ownPullRequestPlan, ownWorkPlan, ownWorkStartPlan, WorkRefused, type OwnWorkAction, type WorkPlan } from '../shared/src/work-plans.ts';
import type { OwnWork, OwnWorkForm, OwnWorkKind, StartInput, WorkAction } from './contract.ts';

type Json = Record<string, any>;
type Act = (kind: OwnWorkKind, label: string, more?: Partial<WorkAction>) => WorkAction;
/** How the panel says own work. `next` is what the person does then, or ''. */
export type OwnWorkWords = { chip: string; tone: string; sentence: string; next: string };

const commands: Record<Exclude<OwnWorkKind, 'do-myself' | 'own-pull-request'>, OwnWorkAction> = { 'own-review': 'review', 'own-hand-over': 'hand_over', 'own-finish': 'finish' };

/** Whose own work a Work Item is and where it stands, or null when nobody does it themselves. */
export function ownWorkIn(item: Json): OwnWork | null {
  const own = ownWorkOf(item as never), stage = ownWorkStage(item as never);
  return own && stage && { mine: own.mine, stage };
}

/** Own work in the words of the panel. `reason` is what Unfold says about a Work Item that stopped. */
export function wordsOf(item: Json, reason: Json | null): OwnWorkWords | null {
  const words = ownWorkWords(item as never), own = ownWorkOf(item as never);
  if (!words || !own) return null;
  const said: Partial<Record<OwnWork['stage'], { sentence: string; next: string }>> = {
    open: own.mine ? { sentence: 'Merging your pull request finishes this work.', next: '' } : { sentence: `${own.name} made this change; no agent did.`, next: 'Look at it and merge it, or ask for changes on the pull request.' },
    reading: { sentence: `An agent reads ${own.mine ? 'your' : `${own.name}’s`} pull request.`, next: 'Its findings come as a comment there.' },
  };
  return { chip: words.chip, tone: words.tone, ...said[words.stage] ?? { sentence: String(reason?.sentence ?? ''), next: String(reason?.fix ?? '') } };
}

/** The offer to do a stopped Work Item yourself, or nothing where Unfold cannot keep that. */
export const offerOf = (detail: Json, viewer: { id: string; role: string } | null, act: Act): WorkAction[] => offersOwnWork(detail as never, viewer) ? [act('do-myself', 'I’ll do this myself')] : [];

/** What the person can ask about the work they do themselves. */
export function ownActionsOf(item: Json, act: Act): WorkAction[] {
  const own = ownWorkOf(item as never), stage = ownWorkStage(item as never);
  if (!own?.mine || stage === 'reading') return [];
  const number = { label: 'Pull request number', placeholder: '57', required: true, max: 12 };
  return [
    ...(own.canReview && own.pullRequest ? [act('own-review', own.reviewRequestedAt ? 'Have it read again' : 'Have an agent read it', { primary: stage === 'turn' })] : []),
    act('own-pull-request', own.pullRequest ? 'Use another pull request' : 'Name the pull request', { text: number }),
    act('own-hand-over', 'Let agents finish it'),
    ...(own.pullRequest ? [] : [act('own-finish', 'It is done')]),
  ];
}

function numberIn(text: string): number {
  const found = /^[#!]?([1-9][0-9]{0,9})$/.exec(text)?.[1] ?? /\/(?:pulls?|merge_requests)\/([1-9][0-9]{0,9})\/?$/.exec(text)?.[1];
  if (!found) throw new WorkRefused('invalid_pull_request', 'Give the number of the pull request, such as 57.');
  return Number(found);
}

/** The change behind one thing a person says about own work. */
export function ownWorkChange(detail: Json, kind: OwnWorkKind, text: string, demo: boolean): WorkPlan {
  if (kind === 'do-myself') return ownWorkStartPlan({ named: quoted(detail.item), body: { workItemId: String(detail.item.id) } }, demo);
  if (kind === 'own-pull-request') return ownPullRequestPlan(detail, numberIn(text), demo);
  return ownWorkPlan(detail, commands[kind], null, demo);
}

/** Where the person can do work themselves, or null when there is nothing to choose or nothing would be kept. */
export function ownWorkForm(options: Json | null): OwnWorkForm | null {
  if (!options || options.demo || options.message) return null;
  const targets = (options.targets as Json[]).map(({ key, repository, baseBranch }) => ({ key: String(key), repository: String(repository), label: baseBranch ? `${repository} at ${baseBranch}` : String(repository) }));
  return { teams: (options.teams as unknown[]).map(String), team: String(options.team), targets, target: String(options.target) };
}

/** The own work behind a filled-in form, with the text the person agrees to. Throws one sentence when something is missing. */
export function plannedOwnWork(options: Json | null, input: StartInput): WorkPlan {
  const form = ownWorkForm(options), title = input.title.trim(), brief = input.brief.trim();
  if (!form) throw new WorkRefused('own_work_nowhere', String(options?.message || 'This Unfold cannot keep work you do yourself.'));
  if (!title) throw new WorkRefused('title_missing', 'Give the work a title.');
  const target = form.targets.find(({ key }) => key === (input.target || form.target));
  if (!target) throw new WorkRefused('choice_missing', 'Choose the repository you work in.');
  const team = input.team || form.team;
  if (!form.teams.includes(team)) throw new WorkRefused('choice_missing', 'Choose one of your Teams.');
  const { message, perform } = ownWorkStartPlan({ named: `"${title}" in ${target.label}`, body: { title, ...(brief ? { brief } : {}), team, target: target.key, ...(input.read ? { reviewWhenOpened: true } : {}) } }, false);
  const requestId = startRequestId(title, randomUUID());
  return { message, perform: (send, confirmation) => perform(send, confirmation, requestId) };
}
