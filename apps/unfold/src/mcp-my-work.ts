import { channelLabel } from '../public/core/channel-label.js';
import type { HandOff, HandOffList } from './handoffs.ts';
import type { ShownPreparedStart } from './prepared-starts.ts';

type Json = Record<string, any>;
type Standing = 'needs' | 'review' | 'running' | 'waiting' | 'finished';
type HandedOff = { handedStanding(row: { workItem: object | null }): Standing; orderHanded<Row>(rows: Row[]): Row[] };

const { handedStanding, orderHanded } = await import(new URL('../public/core/handed-off.js', import.meta.url).href) as HandedOff;

const names: Record<Standing, string> = { needs: 'needs_you', review: 'ready_for_review', running: 'in_progress', waiting: 'not_picked_up', finished: 'finished' };
const counted: Record<Standing, [one: string, more: string]> = {
  needs: ['needs you', 'need you'],
  review: ['has a pull request ready for review', 'have a pull request ready for review'],
  running: ['is queued or being worked on', 'are queued or being worked on'],
  waiting: ['is not picked up yet', 'are not picked up yet'],
  finished: ['is finished', 'are finished'],
};
const standings = Object.keys(counted) as Standing[];

/** The most entries one answer holds, which is also the most Unfold lists. */
export const myWorkLimit = 50;

/** The shape of one entry of `unfold_my_work`, given the shape of a Work Item row. */
export const myWorkEntry = (workItem: Json): Json => ({
  type: 'object',
  properties: {
    standing: { type: 'string', enum: Object.values(names), description: 'needs_you waits for the person; not_picked_up has no Work Item yet, and note says why' },
    handedOverAt: { type: 'string' }, app: { type: 'string', description: 'The app that asked for it' }, startLink: { type: ['string', 'null'], description: 'The link the person started it from, when an AI client prepared it' }, team: { type: ['string', 'null'] },
    project: { type: ['object', 'null'], properties: { id: { type: 'string' }, name: { type: 'string' } } }, task: { type: ['string', 'null'], description: 'The tracker task it came from, as source/task' },
    note: { type: 'string' }, workItem: { ...workItem, type: ['object', 'null'] },
  },
  required: ['standing', 'handedOverAt', 'app', 'startLink', 'team', 'project', 'task', 'note', 'workItem'],
  additionalProperties: false,
});

/** The shape of one start that waits for the person's own yes in Unfold. */
export const preparedEntry: Json = {
  type: 'object',
  properties: {
    link: { type: 'string', description: 'Where the person reads it and presses Start work' }, preparedAt: { type: 'string' }, app: { type: 'string', description: 'The app that asked for it' }, team: { type: 'string' }, repository: { type: 'string' },
    project: { type: ['object', 'null'], properties: { id: { type: 'string' }, name: { type: 'string' } } }, untrusted: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] },
  },
  required: ['link', 'preparedAt', 'app', 'team', 'repository', 'project', 'untrusted'],
  additionalProperties: false,
};

function counts(rows: Json[]): string {
  return standings.flatMap(standing => {
    const count = rows.filter(row => row.standing === names[standing]).length;
    return count ? [`${count} ${counted[standing][count === 1 ? 0 : 1]}`] : [];
  }).join(', ');
}

const startLink = (base: string, id: string): string => `${base}/#start/${id}`;

const isProject = (project: { id: string; name: string } | null, asked: string) => project !== null && (project.id === asked || project.name.toLowerCase() === asked.toLowerCase());

const startedIn = ({ origin }: HandOff, project: string): boolean => origin.kind === 'started' && isProject(origin.project, project);

/** Reads as no prepared starts what an Unfold from before them answers; any other failure stays one. */
export function withoutPreparedStarts(error: unknown): { starts: ShownPreparedStart[] } {
  if ((error as { status?: number }).status === 404) return { starts: [] };
  throw error;
}

/**
 * What the person handed over, what needs them first, with one sentence that says how all of it stands: the newest
 * `limit`, and with `project` only the work started in that project. `prepared` is what still waits for the person to
 * start it. `row` shows a Work Item the way every Unfold tool does.
 */
export function myWork(list: HandOffList, { project, limit, prepared, base }: { project: string; limit: number; prepared: ShownPreparedStart[]; base: string }, row: (item: Json) => Json): { summary: string; demo: boolean; work: Json[]; waitsForYes: Json[] } {
  const asked = (project ? list.handoffs.filter(handoff => startedIn(handoff, project)) : list.handoffs).slice(0, limit);
  const [first] = asked;
  const where = project ? ` in ${first?.origin.kind === 'started' && first.origin.project ? first.origin.project.name : project}` : '';
  const work = orderHanded(asked).map(({ at, channel, prepared: start, team, origin, workItem, note, ...rest }) => ({
    standing: names[handedStanding({ workItem, ...rest })], handedOverAt: at, app: channelLabel(start?.channel ?? channel), startLink: start ? startLink(base, start.id) : null, team,
    project: origin.kind === 'started' ? origin.project : null, task: origin.kind === 'task' ? `${origin.sourceId}/${origin.taskId}` : null,
    note, workItem: workItem ? row(workItem) : null,
  }));
  const needing = work.filter(entry => entry.standing === names.needs).map(entry => `Work Item ${entry.workItem!.id}: ${entry.workItem!.reason?.sentence ?? 'it stopped.'}`);
  const latest = asked.length > 1 && first?.workItem && handedStanding(first) !== 'needs' ? ` The last one handed over, Work Item ${first.workItem.id}, ${counted[handedStanding(first)][0]}.` : '';
  const newest = work.length === limit ? 'The newest ' : '';
  const waitsForYes = prepared.filter(start => !project || isProject(start.project, project)).map(start => ({ link: startLink(base, start.id), preparedAt: start.preparedAt, app: channelLabel(start.channel), team: start.team, repository: start.repository, project: start.project, untrusted: { title: start.title } }));
  const asks = waitsForYes.length ? ` ${waitsForYes.length === 1 ? 'One start waits' : `${waitsForYes.length} starts wait`} for the person to press Start work: ${waitsForYes.map(start => start.link).join(' ')}` : '';
  const said = work.length ? `${newest}${work.length} handed over${where}: ${counts(work)}.${latest}${needing.length ? ` ${needing.join(' ')}` : ''}` : `You handed nothing over${where} yet.`;
  return { summary: list.demo ? `${said}${asks} This is the illustrative demo: nothing ran and nothing was spent.` : `${said}${asks}`, demo: list.demo, work, waitsForYes };
}
