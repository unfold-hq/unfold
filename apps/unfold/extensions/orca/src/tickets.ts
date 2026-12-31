import { randomUUID } from 'node:crypto';
import { startRequestId } from '../shared/public/core/start-request.js';
import { definitionOfReady } from '../shared/public/core/ticket-ready.js';
import { confirmationFor, UnfoldError, type Unfold } from '../shared/extensions/acp-agent/lib/unfold.mjs';
import { startSpend, teamSpendCap } from '../shared/src/hand-off-spend.ts';
import { notePlan, ownWorkPlan, ownWorkStartPlan, stopPlan, takeOverPlan, WorkRefused, type SendChange, type WorkPlan } from '../shared/src/work-plans.ts';
import { holderOf, type Standing } from './holder.ts';
import type { TicketList, TicketRef, TicketRow, TicketTeam, TicketTeams, TicketView, WorkSoFar } from './contract.ts';

type Json = Record<string, any>;

const readsAtOnce = 4;
const titlesRead = 40;
const taskShown = 12_000;
const when = (value: unknown): number => Date.parse(String(value ?? '')) || 0;
const taskPath = ({ source, id }: TicketRef): string => `/api/task-sources/${encodeURIComponent(source)}/tasks/${encodeURIComponent(id)}`;

/** Tickets of which a List gave the title only, by what they are and when they last changed. */
const read = new Map<string, Json>();
const readKey = (unfold: Unfold, task: Json): string => JSON.stringify([unfold.base, task.sourceId, task.id, task.revision]);

async function inTurns<Of, To>(values: readonly Of[], work: (value: Of) => Promise<To>): Promise<To[]> {
  const done: To[] = [];
  for (let at = 0; at < values.length; at += readsAtOnce) done.push(...await Promise.all(values.slice(at, at + readsAtOnce).map(work)));
  return done;
}

/** Who has a ticket: the person themselves, a colleague or the agents, or nobody. */
function takenBy(task: Json, { items, viewer }: Standing): TicketRow['taken'] {
  const item = items.find(entry => entry.provider === task.provider && String(entry.externalId) === String(task.id) && !['done', 'withdrawn'].includes(entry.state));
  if (!item) return null;
  return { ...holderOf(item, viewer), workItemId: String(item.id) };
}

function rowOf(task: Json, standing: Standing): TicketRow {
  const { state, facts } = definitionOfReady(task);
  return {
    source: String(task.sourceId), id: String(task.id), identifier: String(task.identifier ?? ''), title: String(task.title), url: String(task.url ?? ''),
    ready: state, missing: facts.filter(({ ok }) => !ok).map(({ text }) => text), due: when(task.dueAt), at: when(task.updatedAt), taken: takenBy(task, standing),
  };
}

/** A ticket with its text, for a List that gave its title only. One that cannot be read stays a title. */
async function withText(unfold: Unfold, task: Json): Promise<Json> {
  const kept = read.get(readKey(unfold, task));
  if (kept) return kept;
  const found = await unfold.get(taskPath({ source: task.sourceId, id: task.id })).catch(() => null);
  if (!found) return task;
  const whole = found.task ?? found;
  read.set(readKey(unfold, task), whole);
  return whole;
}

async function listOf(unfold: Unfold, source: Json, standing: Standing): Promise<TicketList> {
  const list = { id: String(source.id), name: String(source.name), tracker: String(source.provider), tickets: [], more: false, problem: '' };
  try {
    const { tasks, nextPage } = await unfold.get(`/api/task-sources/${encodeURIComponent(source.id)}/tasks?page=1`) as { tasks: Json[]; nextPage?: number };
    const open = tasks.filter(task => task.status !== 'closed');
    const texts = await inTurns(open.slice(0, titlesRead), task => task.titleOnly ? withText(unfold, task) : Promise.resolve(task));
    return { ...list, tickets: [...texts, ...open.slice(titlesRead)].map(task => rowOf(task, standing)), more: Boolean(nextPage) };
  } catch (error) { return { ...list, problem: error instanceof Error ? error.message : String(error) }; }
}

/** The Lists whose tickets are this project's work: those it names, those the installation set for its repositories, or else any on them. */
export function sourcesOf(sources: Json[], links: Json, targets: string[]): Json[] {
  const named = new Set((links.lists as Json[]).map(({ id }) => String(id)));
  const own = sources.filter(source => named.has(String(source.id)) || source.managedBy === 'configuration' && targets.includes(source.repositoryId));
  return own.length ? own : sources.filter(source => targets.includes(source.repositoryId));
}

/** Every List of a project with its open tickets, each List read on its own so that one that fails leaves the rest. */
export async function readTickets(unfold: Unfold, project: string, standing: Standing): Promise<TicketList[]> {
  const path = `/api/client-projects/${encodeURIComponent(project)}`;
  const [{ project: { targets } }, links, sources] = await Promise.all([unfold.get(path), unfold.get(`${path}/links`).catch(() => ({ lists: [] })), unfold.get('/api/task-sources')]) as [Json, Json, Json[]];
  return Promise.all(sourcesOf(sources, links, targets).map(source => listOf(unfold, source, standing)));
}

const readTask = async (unfold: Unfold, ref: TicketRef): Promise<Json> => { const answer = await unfold.get(taskPath(ref)); return answer.task ?? answer; };

/** One ticket with its text and what is missing before agents can take it. */
export async function readTicket(unfold: Unfold, ref: TicketRef, standing: Standing): Promise<TicketView> {
  const task = await readTask(unfold, ref);
  const { facts, conditions } = definitionOfReady(task);
  return { ...rowOf(task, standing), text: String(task.descriptionMarkdown ?? task.description ?? '').slice(0, taskShown), facts, conditions, revision: String(task.revision) };
}

/** The Teams that can take a ticket, and why there are none. The project's own Team comes first. A ticket without an id is still to be made. */
export async function readTeams(unfold: Unfold, ref: TicketRef, project: string): Promise<TicketTeams> {
  const [status, options] = await Promise.all([ref.id ? unfold.get(`${taskPath(ref)}/ploeg`).catch(() => null) : null, unfold.get('/api/ploeg/start-options')]) as [Json | null, Json];
  const first = (options.projects as Json[]).find(({ id }) => id === project)?.team;
  const offered = (status?.handoff.allowed ? status.teams : options.teams) as Json[];
  const teams: TicketTeam[] = offered.map(({ id, spendCap }) => ({ id: String(id), spend: startSpend(String(id), teamSpendCap(spendCap), null, Boolean(options.demo)) }));
  return { teams: teams.sort((a, b) => Number(b.id === first) - Number(a.id === first)), problem: teams.length ? '' : String(options.message || status?.handoff.reason || 'You have no Team that can take this.') };
}

const named = (task: Json): string => `"${task.title}"`;
const send = (unfold: Unfold): SendChange => (path, body, agreed) => unfold.post(path, body, agreed);

/** The ticket as the first message for the person's own agent. */
export function messageOf({ title, identifier, url, text }: TicketView): string {
  return [`${identifier ? `${identifier}: ` : ''}${title}`, text.trim(), url ? `Ticket: ${url}` : ''].filter(Boolean).join('\n\n');
}

const noPictures = 'Your Unfold takes no pictures for a ticket yet, so this one has none.';

/** Makes a ticket in a List, in Markdown. No agent starts on it. An Unfold from before pictures refuses a large request or ignores the picture, so the ticket is then made without it. */
export async function makeTicket(unfold: Unfold, { source, title, text, picture }: { source: string; title: string; text: string; picture?: string }): Promise<TicketRef & { url: string; problem?: string }> {
  const path = `/api/task-sources/${encodeURIComponent(source)}/tasks`, words = { title, description: text };
  const tooLarge = (error: unknown): boolean => error instanceof UnfoldError && error.status === 413;
  const { task, warnings } = await unfold.post(path, picture ? { ...words, picture } : words).catch(error => { if (picture && tooLarge(error)) return unfold.post(path, words); throw error; }) as Json;
  const problem = picture ? (warnings ?? [noPictures]).join(' ') : '';
  return { source, id: String(task.id), url: String(task.url ?? ''), ...(problem ? { problem } : {}) };
}

/** Adds words to a ticket that is there already, as a comment in its tracker. */
export async function addToTicket(unfold: Unfold, { text, ...ref }: TicketRef & { text: string }): Promise<{ said: string }> {
  await unfold.post(`${taskPath(ref)}/comments`, { text }).catch(error => {
    const older = error instanceof UnfoldError && (error.status === 405 || error.status === 404 && !['source_not_found', 'task_not_found'].includes(String(error.code)));
    throw older ? new WorkRefused('unfold_older', 'Your Unfold cannot add to a ticket yet, so it needs an update first.') : error;
  });
  return { said: 'Your words stand on the ticket.' };
}

/** Records that the person does a ticket of `project` themselves. Answers the Work Item that Unfold follows it with. */
export async function takeTicket(unfold: Unfold, ref: TicketRef, project: string): Promise<string> {
  const task = await readTask(unfold, ref);
  const { message, perform } = ownWorkStartPlan({ named: named(task), body: { project, task: { source: ref.source, id: ref.id } } }, false);
  const { result } = await perform(send(unfold), confirmationFor(message), startRequestId(String(task.title), randomUUID()));
  return String(result.workItem.id);
}

type Given = { said: string; workItemId: string };
/** A ticket somebody gives to agents: the project it is work of, the Team and the revision they read. `doneWhen` is what they added because the ticket does not say when it is done, `note` is what else they tell the agents, `picture` is what they show them, and `work` is what they already did on it. */
type Giving = { ref: TicketRef; project: string; team: string; revision: string; doneWhen: string; note?: string; work?: WorkSoFar; picture?: string };

/** Gives a ticket to a Team by assigning it in the tracker, as a person would there. */
async function assign(unfold: Unfold, { ref, project, team, revision }: Giving): Promise<Given> {
  const status = await unfold.post(`${taskPath(ref)}/handoff`, { team, revision, project }) as Json;
  return { said: [`Team ${team} has it.`, ...(status.warnings ?? [])].join(' '), workItemId: String(status.workItems?.[0]?.id ?? '') };
}

const pictureKinds: Record<string, string> = { iVBORw: 'png', '/9j/': 'jpg', UklGR: 'webp' };

/** Puts a picture with a Work Item, for the agents that start on it. Answers why it did not come along, or ''. */
async function showAgents(unfold: Unfold, workItemId: string, picture: string): Promise<string> {
  const kind = Object.entries(pictureKinds).find(([start]) => picture.startsWith(start))?.[1] ?? 'png';
  const about = new URLSearchParams({ name: `what-they-saw.${kind}`, note: 'A picture of what the person who asked for this was looking at.' });
  try { await unfold.upload(`/api/ploeg/work-items/${workItemId}/context?${about}`, Buffer.from(picture, 'base64')); return ''; }
  catch (error) { return `The agents do not see your picture: ${error instanceof Error ? error.message : String(error)}`; }
}

/** Gives a ticket to a Team where nobody can be assigned in the tracker: Ploeg makes its Work Item and the agents start. */
async function handOver(unfold: Unfold, { ref, project, team, doneWhen, note, work, picture }: Giving): Promise<Given> {
  const task = await readTask(unfold, ref);
  const start = ownWorkStartPlan({ named: named(task), body: { project, team, task: { source: ref.source, id: ref.id }, ...(work ? { branch: work.branch } : {}) } }, false);
  const { result } = await start.perform(send(unfold), confirmationFor(start.message), startRequestId(String(task.title), randomUUID()));
  const workItemId = String(result.workItem.id), detail = () => unfold.get(`/api/ploeg/work-items/${workItemId}`) as Promise<Json>;
  const unseen = picture ? await showAgents(unfold, workItemId, picture) : '', given = (said: string): Given => ({ said: [said, unseen].filter(Boolean).join(' '), workItemId });
  const over = ownWorkPlan(await detail(), 'hand_over', work?.pullRequest || null, false);
  await over.perform(send(unfold), confirmationFor(over.message), randomUUID());
  const words = [doneWhen && `Done when: ${doneWhen}`, note].filter(Boolean).join('\n\n');
  if (!words) return given(`Team ${team} has it.`);
  const told = notePlan(await detail(), words, false);
  await told.perform(send(unfold), confirmationFor(told.message), randomUUID());
  return given(`Team ${team} has it, with what you added.`);
}

/** Gives a ticket to agents: assigned in the tracker where that starts them, or else as a Work Item they get at once. An Assignment cannot name a branch or carry a picture, so work somebody already did and work with a picture always go as a Work Item. */
export async function giveTicket(unfold: Unfold, giving: Giving): Promise<Given> {
  const status = await unfold.get(`${taskPath(giving.ref)}/ploeg`) as Json;
  if (status.demo) throw new WorkRefused('ploeg_demo', 'This is the demo, so no agent starts.');
  return status.handoff.allowed && !giving.doneWhen && !giving.note && !giving.work && !giving.picture ? assign(unfold, giving) : handOver(unfold, giving);
}

/** Takes work back from agents. A running agent stops at its next safe point, and then the work waits for the person. Work no agent is on yet is the person's own again at once, on the same branch. */
export async function bringBack(unfold: Unfold, id: string): Promise<{ said: string }> {
  const detail = await unfold.get(`/api/ploeg/work-items/${encodeURIComponent(id)}`) as Json, item = detail.item as Json;
  const agree = ({ message, perform }: WorkPlan) => perform(send(unfold), confirmationFor(message), randomUUID());
  if ((detail.runs ?? []).some((run: Json) => run.state === 'running')) return { said: (await agree(takeOverPlan(detail, false))).said };
  await agree(stopPlan(detail, false));
  await agree(ownWorkStartPlan({ named: named(item), body: { workItemId: id } }, false));
  return { said: `Work Item ${id} is yours again, and no agent works on it.` };
}
