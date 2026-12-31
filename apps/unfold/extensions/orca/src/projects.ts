import { confirmationFor, UnfoldError, type Unfold } from '../shared/extensions/acp-agent/lib/unfold.mjs';
import { projectWork } from '../shared/public/core/project-work.js';
import { workItemState } from '../shared/public/core/states.js';
import { toneOf } from './board.ts';
import { holderOf, type Standing } from './holder.ts';
import type { ProjectAbout, ProjectPart, ProjectTurn, ProjectView, ProjectWorkGroup, ProjectWorkRow } from './contract.ts';

type Json = Record<string, any>;

const tooOld = 'This Unfold is too old to talk about a project here. Ask whoever runs it for a newer version.';
const when = (value: unknown): number => Date.parse(String(value ?? '')) || 0;

function workRow(work: Json, namesRepository: boolean, { items, viewer }: Standing): ProjectWorkRow {
  const from = work.list ? `From ${work.list}` : String(work.startedBy ?? '');
  return { id: String(work.id), title: String(work.title), holder: holderOf(items.find(({ id }) => String(id) === String(work.id)) ?? work, viewer), waitsFor: String(work.waitsFor ?? ''), where: [from, namesRepository ? work.repository : ''].filter(Boolean).join(' · '), at: when(work.startedAt) };
}

function partView(part: Json): ProjectPart {
  if (part.kind !== 'news') return part as ProjectPart;
  const state = workItemState(part.state);
  return { kind: 'news', id: String(part.workItemId), title: String(part.title), chip: state.label, tone: toneOf(state.tone), waitsFor: String(part.waitsFor ?? '') };
}

const turnView = ({ id, text, state, doing, parts }: Json): ProjectTurn => ({ id: String(id), text: String(text), stopped: state === 'cancelled', doing: state === 'active' ? String(doing || 'Thinking') : '', parts: (parts as Json[]).map(partView) });

const aboutOf = (project: Json, work: Json[]): ProjectAbout => ({
  brief: String(project.brief ?? ''), team: String(project.team ?? ''), repositories: [...new Set(work.map(item => String(item.repository ?? '')).filter(Boolean))],
  files: ((project.files ?? []) as Json[]).map(({ id, name, bytes, onDemand }) => ({ id: String(id), name: String(name), bytes: Number(bytes) || 0, onDemand: onDemand === true })),
});

function projectView({ project, work, workError }: Json, conversation: Json, page: string, standing: Standing): ProjectView {
  const several = project.targets.length > 1;
  return {
    id: project.id, name: project.name, page, goal: project.goal, notes: (project.notes as Json[]).map(note => String(note.text)), about: aboutOf(project, work), problem: String(workError ?? ''),
    groups: projectWork(work).filter(({ items }) => items.length).map(({ key, title, tone, items }) => ({ key: key as ProjectWorkGroup['key'], title, tone: toneOf(tone), rows: (items as Json[]).map(item => workRow(item, several, standing)) })),
    turns: (conversation.turns as Json[]).map(turnView), older: conversation.older, answering: conversation.answering, mayTalk: conversation.mayTalk,
  };
}

/** One project as the person at this computer works in it. Its work is read first, because news about it lands in the conversation then. */
export async function readProject(unfold: Unfold, id: string, standing: Standing): Promise<ProjectView> {
  const path = `/api/client-projects/${encodeURIComponent(id)}`;
  const detail = await unfold.get(path);
  const conversation = await unfold.get(`${path}/conversation`).catch(error => { throw error instanceof UnfoldError && error.status === 404 ? new Error(tooOld) : error; });
  return projectView(detail, conversation, `${unfold.base}/#projects/${id}`, standing);
}

/** Says something in the conversation of a project. */
export const sayIn = (unfold: Unfold, id: string, text: string): Promise<unknown> => unfold.post(`/api/client-projects/${encodeURIComponent(id)}/conversation`, { text });
/** Presses the button of an offer, or turns it down. `agreed` is the whole text of the offer as the person read it. */
export const decideIn = (unfold: Unfold, id: string, offer: string, yes: boolean, agreed: string): Promise<unknown> => unfold.post(`/api/client-projects/${encodeURIComponent(id)}/conversation/offers/${encodeURIComponent(offer)}`, { yes }, yes ? confirmationFor(agreed) : undefined);
/** Stops the answer that is being written. */
export const stopIn = (unfold: Unfold, id: string): Promise<unknown> => unfold.post(`/api/client-projects/${encodeURIComponent(id)}/conversation/stop`, {});
