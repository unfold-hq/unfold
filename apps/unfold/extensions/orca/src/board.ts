import { ownStepOf } from '../shared/public/core/own-computer-rules.js';
import { ownWorkOf, ownWorkWords } from '../shared/public/core/own-work.js';
import { listReason, waitingGroup } from '../shared/public/core/reasons.js';
import { workItemState } from '../shared/public/core/states.js';
import type { Board, BoardGroup, BoardRow, ProjectRow, Tone } from './contract.ts';

type Json = Record<string, any>;

/** What Unfold answered about the person's work: the Now page and what they handed over. `viewer` is their id, or '' for somebody who may only look. */
export type Read = { now: Json; handoffs: Json[]; viewer: string };

const tones: Record<string, Tone> = { neutral: 'neutral', live: 'accent', attention: 'warning', review: 'accent', success: 'success', danger: 'danger', severe: 'danger' };
const titles: Record<BoardGroup['key'], string> = { needs: 'Needs you', review: 'Ready for your review', own: 'You’re on it', proposed: 'Proposed', running: 'Running', yours: 'Started by you' };
const statesOf: Partial<Record<BoardGroup['key'], string>> = { needs: 'needs_human', review: 'awaiting_review', proposed: 'proposed' };
/** What a step says that waits for the person who looks at it. */
export const yourTurn = 'Your turn';
const rowsShown = 50;
const shownFinishedMs = 24 * 3600_000;
const unfinished = new Set(['ingested', 'queued', 'leased', 'active']);

/** The colour Orca gives one of Unfold's tones. */
export const toneOf = (tone: unknown): Tone => tones[String(tone)] ?? 'neutral';
/** `owner/repo` of a Work Item, or '' when no repository is known. */
export const repositoryOf = (item: Json): string => item?.target?.owner && item.target.repo ? `${item.target.owner}/${item.target.repo}` : '';
const place = (item: Json): string => [repositoryOf(item), item.team].filter(Boolean).join(' · ');
const when = (value: unknown): number => Date.parse(String(value ?? '')) || 0;
const named = (title: unknown, id: unknown): string => String(title ?? '').trim() || `Work Item ${id}`;

/** The branches that belong to a Work Item: the one its latest attempt works on and the one its person does. */
const branchesOf = (item: Json): string[] => [item.latestShift?.branch, ownWorkOf(item as never)?.branch].filter(Boolean).map(String);
const isMine = (item: Json): boolean => ownWorkOf(item as never)?.mine === true;

function itemRow(item: Json, demo: boolean, viewer: string): BoardRow {
  const reason = ownWorkWords(item) ?? listReason(item, { demo });
  const meta = workItemState(item.state);
  return { id: String(item.id), title: named(item.title, item.id), chip: ownStepOf({ item }, viewer)?.mine ? yourTurn : reason?.chip ?? meta.label, tone: toneOf(reason?.tone ?? meta.tone), where: place(item), at: when(item.updatedAt) };
}

function runningRows(runs: Json[]): BoardRow[] {
  const byItem = new Map<string, Json[]>();
  for (const run of runs) if (run.workItemId) byItem.set(String(run.workItemId), [...byItem.get(String(run.workItemId)) ?? [], run]);
  return [...byItem].map(([id, working]) => ({ id, title: named(working[0].workItemTitle, id), chip: [...new Set(working.map(run => run.role))].join(', '), tone: 'neutral', where: [working[0].round ? `Round ${working[0].round}` : '', working[0].team].filter(Boolean).join(' · '), at: Math.min(...working.map(run => when(run.startedAt)).filter(Boolean)) || 0 }));
}

function yours({ handoffs, now, viewer }: Read, shown: Set<string>, at: number): BoardRow[] {
  return handoffs.flatMap(({ workItem }) => {
    if (!workItem || shown.has(String(workItem.id))) return [];
    const recent = at - when(workItem.updatedAt) < shownFinishedMs;
    return unfinished.has(workItem.state) || recent ? [itemRow(workItem, now.demo, viewer)] : [];
  });
}

/** The board of a read: what needs the person first, then reviews, proposals, what runs and what they started themselves. */
export function boardOf(read: Read, branch = '', at = Date.now()): Board {
  const { now, viewer } = read;
  const waiting = (now.waiting ?? []) as Json[];
  const own = ((now.own ?? []) as Json[]).filter(isMine);
  const ownIds = new Set(own.map(item => String(item.id)));
  const rows: Record<BoardGroup['key'], BoardRow[]> = { needs: [], review: [], own: own.map(item => itemRow(item, now.demo, viewer)), proposed: [], running: runningRows(((now.running ?? []) as Json[]).filter(run => !ownIds.has(String(run.workItemId)))), yours: [] };
  for (const item of waiting) {
    const row = itemRow(item, now.demo, viewer), key = waitingGroup(item) as 'needs' | 'review' | 'proposed';
    rows[key].push(key === 'needs' || ownWorkOf(item as never) || listReason(item, { demo: now.demo }) ? row : { ...row, chip: '' });
  }
  rows.yours = yours(read, new Set(Object.values(rows).flat().map(row => row.id)), at);
  const groups = (Object.keys(rows) as BoardGroup['key'][]).filter(key => rows[key].length).map(key => ({ key, title: titles[key], rows: rows[key].slice(0, rowsShown), more: rows[key].length > rowsShown || (now.truncatedStates ?? []).includes(statesOf[key]) }));
  return { groups, needs: rows.needs.length, review: rows.review.length, running: rows.running.length, here: hereOf(read, branch) };
}

/** The projects at hand, as Unfold's own menu lists them, with how much waits there. An Unfold from before that names none. */
export const projectsOf = ({ now }: Read): ProjectRow[] => ((now.projects ?? []) as Json[]).map(({ id, name }) => ({ id: String(id), name: String(name), waiting: ((now.waiting ?? []) as Json[]).filter(item => item.project === id).length }));

/** What Unfold itself could not read for this board, in its own words. */
export const problemsOf = ({ now }: Read): string => Object.values(now.errors ?? {}).map(String).join(' ');

/** Every Work Item a read knows, each once. */
export function itemsOf({ now, handoffs }: Read): Json[] {
  const items = [...(now.waiting ?? []), ...(now.own ?? []), ...(now.active ?? []), ...handoffs.map(entry => entry.workItem).filter(Boolean)] as Json[];
  return [...new Map(items.map(item => [String(item.id), item])).values()];
}

/** The Work Item a branch belongs to, as far as a read knows. */
export const itemOn = (read: Read, branch: string): Json | undefined => branch ? itemsOf(read).find(item => branchesOf(item).includes(branch)) : undefined;

function hereOf(read: Read, branch: string): BoardRow | null {
  const item = itemOn(read, branch.replace(/^refs\/heads\//, ''));
  return item ? itemRow(item, read.now.demo, read.viewer) : null;
}

/** What the status bar says: how much waits for the person, and on hover what runs. */
export function statusOf(board: Board): { text: string; tooltip: string; tone: Tone } {
  const { needs, review } = board;
  const parts = [needs ? `${needs} ${needs === 1 ? 'needs' : 'need'} you` : '', review ? `${review} ready for your review` : '', board.running ? `${board.running} running` : ''].filter(Boolean);
  const waiting = needs + review;
  return { text: waiting ? `${waiting} waiting` : board.running ? `${board.running} running` : 'Unfold', tooltip: parts.join(', ') || 'Nothing waits for you in Unfold', tone: needs ? 'warning' : review ? 'accent' : 'neutral' };
}

/** What to notify a person about: what waits for them now and did not at the last look, the most urgent first. */
export function newlyWaiting(board: Board, known: Set<string>): { title: string; body: string }[] {
  return board.groups.filter(group => group.key === 'needs' || group.key === 'review').flatMap(group => group.rows.filter(row => !known.has(waitingKey(row))).map(row => ({ title: row.chip || group.title, body: [row.title, row.where].filter(Boolean).join('\n') })));
}

/** What tells one wait of a Work Item from the next one. */
export const waitingKey = (row: BoardRow): string => `${row.id}:${row.at}`;
