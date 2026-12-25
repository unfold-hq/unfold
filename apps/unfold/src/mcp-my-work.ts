import type { HandOff, HandOffList } from './handoffs.ts';

type Json = Record<string, any>;
type Standing = 'needs' | 'review' | 'running' | 'waiting' | 'finished';
type HandedOff = { handedStanding(row: { workItem: object | null }): Standing; orderHanded<Row>(rows: Row[]): Row[]; channelLabel(channel: unknown): string };

const { handedStanding, orderHanded, channelLabel } = await import(new URL('../public/core/handed-off.js', import.meta.url).href) as HandedOff;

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
    handedOverAt: { type: 'string' }, app: { type: 'string', description: 'The app the person used' }, team: { type: ['string', 'null'] },
    project: { type: ['object', 'null'], properties: { id: { type: 'string' }, name: { type: 'string' } } }, task: { type: ['string', 'null'], description: 'The tracker task it came from, as source/task' },
    note: { type: 'string' }, workItem: { ...workItem, type: ['object', 'null'] },
  },
  required: ['standing', 'handedOverAt', 'app', 'team', 'project', 'task', 'note', 'workItem'],
  additionalProperties: false,
});

function counts(rows: Json[]): string {
  return standings.flatMap(standing => {
    const count = rows.filter(row => row.standing === names[standing]).length;
    return count ? [`${count} ${counted[standing][count === 1 ? 0 : 1]}`] : [];
  }).join(', ');
}

function startedIn(handoff: HandOff, project: string): boolean {
  const { origin } = handoff;
  return origin.kind === 'started' && origin.project !== null && (origin.project.id === project || origin.project.name.toLowerCase() === project.toLowerCase());
}

/**
 * What the person handed over, what needs them first, with one sentence that says how all of it stands: the newest
 * `limit`, and with `project` only the work started in that project. `row` shows a Work Item the way every Unfold tool does.
 */
export function myWork(list: HandOffList, { project, limit }: { project: string; limit: number }, row: (item: Json) => Json): { summary: string; demo: boolean; work: Json[] } {
  const asked = (project ? list.handoffs.filter(handoff => startedIn(handoff, project)) : list.handoffs).slice(0, limit);
  const [first] = asked;
  const where = project ? ` in ${first?.origin.kind === 'started' && first.origin.project ? first.origin.project.name : project}` : '';
  const work = orderHanded(asked).map(({ at, channel, team, origin, workItem, note, ...rest }) => ({
    standing: names[handedStanding({ workItem, ...rest })], handedOverAt: at, app: channelLabel(channel), team,
    project: origin.kind === 'started' ? origin.project : null, task: origin.kind === 'task' ? `${origin.sourceId}/${origin.taskId}` : null,
    note, workItem: workItem ? row(workItem) : null,
  }));
  const needing = work.filter(entry => entry.standing === names.needs).map(entry => `Work Item ${entry.workItem!.id}: ${entry.workItem!.reason?.sentence ?? 'it stopped.'}`);
  const newest = work.length === limit ? 'The newest ' : '';
  const said = work.length ? `${newest}${work.length} handed over${where}: ${counts(work)}.${needing.length ? ` ${needing.join(' ')}` : ''}` : `You handed nothing over${where} yet.`;
  return { summary: list.demo ? `${said} This is the illustrative demo: nothing ran and nothing was spent.` : said, demo: list.demo, work };
}
