import type { AppConfig, User } from '../types.ts';
import type { Links } from '../links.ts';
import { ticketText, ticketTitle } from '../../public/core/refine-text.js';
import { directWaits, titled } from '../../public/core/refine-scope.js';
import type { EstimateDesk } from '../estimate/desk.ts';
import type { BoardShape, TaskBoard } from '../task-providers/registry.ts';
import { fileRequest, TaskError } from '../task-providers/shared.ts';
import { cached, linkedSource, setupProviders, type SetupProvider } from '../task-setup.ts';
import type { TaskSourceConfig } from '../tasks.ts';
import type { RefinementDesk } from './desk.ts';
import type { RefinementAnswer } from './routes.ts';
import { buildOrder } from './sheet.ts';
import type { Board, Refinement, Story, StoryTicket } from './types.ts';

/** The trackers that take tickets, the usual hours per approved Story when there is an estimate, and the shape of the project when one is named. */
export type BoardView = { providers: SetupProvider[]; hours: Record<string, number>; shape: BoardShape | null };
/** The Refinement after some of the tickets were made, how many were, how much is left to do with the same request, and how many of the waits between the tickets are set. */
export type BoardProgress = { refinement: Refinement; made: number; left: number; links: { set: number; of: number } };

const ticketsAtOnce = 4;
const linksAtOnce = 6;
const unanswered = ['task_timeout', 'task_unreachable', 'task_response_invalid'];
/** The place in the build order, as the value of a number field. */
export const buildPlace = 'order';

const invalid = (message: string): never => { throw new TaskError(400, 'refinement_board_invalid', message); };
const text = (value: unknown, label: string, max: number): string => typeof value === 'string' && value.length <= max ? value : invalid(`${label} is missing.`);

function worded(error: unknown, tracker: string): unknown {
  if (!(error instanceof TaskError)) return error;
  if (error.code === 'report_write_forbidden') return new TaskError(502, 'refinement_board_refused', `${tracker} does not let your account add or change tasks in this List. Ask for access there, or link another account.`);
  if (error.code === 'report_target_missing') return new TaskError(502, 'refinement_board_refused', `${tracker} could not find this List or one of its tasks with your account.`);
  if (error.code === 'report_tracker_failed') return new TaskError(502, 'refinement_board_refused', error.message.replace('The tracker', tracker));
  return error;
}

/** Turns approved Stories into tickets on the tracker people already work in, with the account of the person who asks. A Story gets one ticket: what was made is written down one by one, and a ticket whose answer never came is looked for before another is made. */
export class BoardDesk {
  private readonly config: AppConfig;
  private readonly links: Links | undefined;
  private readonly refinements: Pick<RefinementDesk, 'shown' | 'boarded'>;
  private readonly estimates: Pick<EstimateDesk, 'usualHours'>;
  private readonly now: () => string;
  private readonly busy = new Set<string>();

  constructor({ config, links, refinements, estimates, now = () => new Date().toISOString() }: { config: AppConfig; links?: Links; refinements: Pick<RefinementDesk, 'shown' | 'boarded'>; estimates: Pick<EstimateDesk, 'usualHours'>; now?: () => string }) {
    this.config = config; this.links = links; this.refinements = refinements; this.estimates = estimates; this.now = now;
  }

  private editable(user: User, id: string): Refinement {
    const { refinement, mayEdit } = this.refinements.shown(user, id);
    if (!mayEdit) throw new TaskError(403, 'forbidden', 'Viewers cannot put Stories on a board.');
    return refinement;
  }

  private async opened(user: User, provider: string, project: string): Promise<{ source: TaskSourceConfig; board: TaskBoard; shape: BoardShape; label: string }> {
    const { adapter, source } = await linkedSource(this.config, this.links, user.id, provider);
    if (!adapter.board) throw new TaskError(404, 'setup_unsupported', `Unfold cannot put Stories in ${adapter.label} yet.`);
    let checked: string;
    try { checked = adapter.project(project); } catch { return invalid('Choose a List from the list.'); }
    const at = { ...source, project: checked };
    const shape = await adapter.board.shape(checked, cached(at));
    if (shape.archived) throw new TaskError(409, 'refinement_board_archived', `${shape.name} is archived in ${adapter.label}. Choose another List.`);
    return { source: at, board: adapter.board, shape, label: adapter.label };
  }

  async shown(user: User, id: string, { provider, project }: { provider: string; project: string }): Promise<BoardView> {
    this.editable(user, id);
    return {
      providers: setupProviders(this.config, this.links, user.id).filter(entry => entry.board),
      hours: this.estimates.usualHours(user, id),
      shape: provider && project ? (await this.opened(user, provider, project)).shape : null,
    };
  }

  private chosen(refinement: Refinement, shape: BoardShape, input: Record<string, unknown>): { board: Board; stories: Story[]; all: Story[] } {
    const type = input.type === undefined ? '' : text(input.type, 'The task type', 64);
    if (type && !shape.types.some(entry => entry.id === type)) return invalid('Choose a task type from the list.');
    const given = input.values ?? {};
    if (!given || typeof given !== 'object' || Array.isArray(given)) return invalid('Choose a value per field.');
    const values: Record<string, string> = {};
    for (const [fieldId, value] of Object.entries(given)) {
      if (value === '') continue;
      const field = shape.fields.find(entry => entry.id === fieldId);
      if (!field || (field.kind === 'number' ? value !== buildPlace : !field.options.some(option => option.id === value))) return invalid(`${field?.name ?? 'A field'} does not hold that value any more. Choose it again.`);
      values[fieldId] = value as string;
    }
    const missing = shape.fields.find(field => field.required && !values[field.id]);
    if (missing) return invalid(`Choose a value for ${missing.name}. The List requires it.`);
    if (!Array.isArray(input.stories) || !input.stories.length) return invalid('Choose the Stories to put on the board.');
    const all = buildOrder(refinement.epics.flatMap(epic => refinement.stories.filter(story => story.epicId === epic.id && story.state === 'approved')));
    const wanted = new Set(input.stories);
    const stories = all.filter(story => wanted.has(story.id));
    if (stories.length !== wanted.size) throw new TaskError(409, 'refinement_story_unapproved', 'Only approved Stories go on the board. Reload the page to see which those are.');
    return { all, stories, board: { ...refinement.board, provider: text(input.provider, 'The tracker', 64), project: text(input.project, 'The List', 64), name: shape.name, type, values, epicInTitle: input.epicInTitle !== false, tickets: refinement.board?.tickets ?? [] } };
  }

  /** Makes the next few tickets of the chosen Stories, or once all are there, what they wait on. Asking again with the same choice goes on where it was. */
  async put(user: User, id: string, input: Record<string, unknown>, origin: string): Promise<BoardProgress> {
    const refinement = titled(this.editable(user, id));
    if (refinement.work) throw new TaskError(409, 'refinement_working', 'The model is still working on this. Wait until it is done, or stop it.');
    if (this.busy.has(id)) throw new TaskError(409, 'refinement_board_busy', 'Tickets for these Stories are being made right now. Wait a moment and look again.');
    this.busy.add(id);
    try {
      const { source, board: tracker, shape, label } = await this.opened(user, text(input.provider, 'The tracker', 64), text(input.project, 'The List', 64));
      const { board, stories, all } = this.chosen(refinement, shape, input);
      this.refinements.boarded(user, id, now => ({ ...board, tickets: now?.tickets ?? [], ...(now?.former ? { former: now.former } : {}) }));
      try { return await this.next(user, refinement, { source, tracker, shape, board, stories, all, origin }); }
      catch (error) { throw worded(error, label); }
    } finally { this.busy.delete(id); }
  }

  private async next(user: User, refinement: Refinement, { source, tracker, shape, board, stories, all, origin }: { source: TaskSourceConfig; tracker: TaskBoard; shape: BoardShape; board: Board; stories: Story[]; all: Story[]; origin: string }): Promise<BoardProgress> {
    const { id } = refinement;
    const call = (method: 'POST' | 'PUT' | 'PATCH' | 'GET', path: string, body?: unknown) => fileRequest(source, method, path, body);
    let current = this.refinements.shown(user, id).refinement;
    const ticketOf = (storyId: string) => current.board!.tickets.find(ticket => ticket.storyId === storyId);
    const keep = (ticket: StoryTicket) => { current = this.refinements.boarded(user, id, now => ({ ...now!, tickets: [...now!.tickets.filter(other => other.storyId !== ticket.storyId), ticket] })); };
    const drop = (storyId: string) => { current = this.refinements.boarded(user, id, now => ({ ...now!, tickets: now!.tickets.filter(other => other.storyId !== storyId || other.id) })); };
    const waiting = () => stories.filter(story => !ticketOf(story.id)?.id);
    const hours = this.estimates.usualHours(user, id);
    const epics = new Map(refinement.epics.map(epic => [epic.id, epic.title]));
    let made = 0;
    for (const story of waiting().slice(0, ticketsAtOnce)) {
      const link = `${origin}/#refine/${id}/stories/${story.id}`;
      const before = ticketOf(story.id);
      const title = ticketTitle(story, board.epicInTitle ? epics.get(story.epicId) ?? '' : '');
      const ticket: StoryTicket = before ?? { storyId: story.id, version: story.version, title, provider: board.provider, project: board.project, id: '', url: '', at: this.now(), by: user.name, waitsOn: [] };
      if (before) {
        const found = await tracker.find(before.project, link, before.at, cached({ ...source, project: before.project }, { fresh: true }));
        if (found) { keep({ ...before, id: found.id, url: found.url }); made += 1; continue; }
      }
      keep({ ...ticket, version: story.version, title, project: board.project, at: this.now(), by: user.name });
      try {
        const values = shape.fields.flatMap(field => board.values[field.id] ? [{ field, value: field.kind === 'number' ? all.indexOf(story) + 1 : board.values[field.id] }] : []);
        const filed = await tracker.create(board.project, { title, body: ticketText(refinement, story, link), hours: hours[story.id] ?? null, type: board.type, values }, call);
        keep({ ...ticketOf(story.id)!, id: filed.id, url: filed.url });
        made += 1;
      } catch (error) {
        if (!(error instanceof TaskError) || !unanswered.includes(error.code)) drop(story.id);
        throw error;
      }
    }
    const direct = [...directWaits(all.filter(story => { const ticket = ticketOf(story.id); return ticket?.id && ticket.provider === board.provider; }))].flatMap(([storyId, others]) => others.map((other: string) => [storyId, other] as const));
    const unlinked = () => direct.filter(([storyId, other]) => !ticketOf(storyId)!.waitsOn.includes(other));
    if (!waiting().length && !made) {
      for (const [storyId, other] of unlinked().slice(0, linksAtOnce)) {
        const ticket = ticketOf(storyId)!;
        await tracker.waitsOn(ticket.id, ticketOf(other)!.id, call);
        keep({ ...ticket, waitsOn: [...ticket.waitsOn, other] });
      }
    }
    const left = unlinked().length;
    return { refinement: current, made, left: waiting().length + left, links: { set: direct.length - left, of: direct.length } };
  }

  /** Forgets the tickets, so that the Stories can go on a board again. The tickets themselves stay where they are. */
  forget(user: User, id: string): Refinement {
    this.editable(user, id);
    if (this.busy.has(id)) throw new TaskError(409, 'refinement_board_busy', 'Tickets for these Stories are being made right now. Wait a moment and look again.');
    return this.refinements.boarded(user, id, board => board && { ...board, tickets: [], former: [] });
  }
}

const boardPath = /^\/api\/refinements\/([^/]+)\/board$/;
/** Whether a request is about the board that takes the Stories of a Refinement. */
export const isBoardRoute = (path: string): boolean => boardPath.test(path);

/** Serves the board routes. A refusal is thrown with its status and code. */
export async function boardRoute(desk: BoardDesk, { method, path, query, user, body, origin }: { method: string; path: string; query: URLSearchParams; user: User; body: () => Promise<Record<string, unknown>>; origin: string }): Promise<RefinementAnswer> {
  const id = decodeURIComponent(boardPath.exec(path)![1]);
  if (method === 'GET') return { status: 200, body: await desk.shown(user, id, { provider: query.get('provider') ?? '', project: query.get('project') ?? '' }) };
  if (method === 'POST') return { status: 200, body: await desk.put(user, id, await body(), origin) };
  if (method === 'DELETE') return { status: 200, body: { refinement: desk.forget(user, id) } };
  throw new TaskError(405, 'method', 'Look at the board with GET, put Stories on it with POST or forget the tickets with DELETE.');
}
