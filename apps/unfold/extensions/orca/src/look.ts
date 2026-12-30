import { randomUUID } from 'node:crypto';
import { confirmationFor, UnfoldError, type Unfold } from '../shared/extensions/acp-agent/lib/unfold.mjs';
import { actionLines, everyLine } from '../shared/public/core/action-lines.js';
import { shortPath, spokenLine } from '../shared/public/core/action-words.js';
import { opening } from '../shared/public/core/agent-text.js';
import { latestOutput, planStep } from '../shared/public/core/latest-output.js';
import { projectWork } from '../shared/public/core/project-work.js';
import { foldTranscript } from '../shared/public/core/run-transcript.js';
import { takeControlOffer } from '../shared/public/core/take-over-rules.js';
import { correctPlan, notePlan, type SendChange, type WorkPlan } from '../shared/src/work-plans.ts';
import type { LookLine, LookScene, SayTo, WorkLook, WorkView } from './contract.ts';
import { planned, workView, type Viewer } from './work.ts';

type Json = Record<string, any>;
type Course = { after: number; entries: Json[]; whole: boolean };

const entriesKept = 1200;
const pagesAtOnce = 10;
const coursesKept = 12;
const linesShown = 60;
const runsShown = 3;
const sceneLines = 14;
const longestSceneLine = 200;
const longestSaid = 1500;
const longestDone = 240;
/** The most characters a project keeps in one note, which is Unfold's own limit. */
const longestForAll = 500;

const when = (value: unknown): number => Date.parse(String(value ?? '')) || 0;
const oneLine = (text: unknown): string => { const line = String(text ?? '').replace(/\s+/g, ' ').trim(); return line.length > longestDone ? `${line.slice(0, longestDone - 1)}…` : line; };
const line = (from: Pick<LookLine, 'id' | 'at' | 'kind' | 'text'> & Partial<LookLine>): LookLine => ({ by: '', did: '', tone: 'neutral', running: false, lines: null, ...from });

/** The Runs somebody looks at, oldest first: the last ones that started, with one that works at the end. */
export function runsLookedAt(detail: Json): Json[] {
  const began = ((detail.runs ?? []) as Json[]).filter(run => !run.shadow && run.startedAt).toSorted((a, b) => Number(a.state === 'running') - Number(b.state === 'running') || when(a.startedAt) - when(b.startedAt));
  return began.slice(-runsShown);
}

function lineOf(row: Json): LookLine[] {
  const at = Number(row.at) || 0, id = String(row.key);
  if (row.type === 'said') { const text = opening(row.text, longestSaid); return text ? [line({ id, at, kind: 'said', text })] : []; }
  if (row.type === 'call' || row.type === 'group') {
    const { did, doing, what } = row.words;
    const more = row.type === 'group' && row.words.what === row.rows[0]?.words?.what && row.calls > 1 ? ` ×${row.calls}` : '';
    return [line({ id, at, kind: 'did', did: row.running ? doing || did : did, text: oneLine(what) + more, tone: row.trouble ? 'danger' : 'neutral', running: Boolean(row.running), lines: row.lines ?? null })];
  }
  return row.type === 'thought' || !row.text ? [] : [line({ id, at, kind: 'note', text: oneLine(row.text), tone: row.type === 'end' ? 'danger' : 'neutral' })];
}

function changedIn(rows: Json[]): Json[] {
  return rows.filter(row => row.type === 'call' && row.activity === 'change' && !row.trouble);
}

/** The files edits touched, each once, with the lines they added and removed. */
function filesOf(changes: Json[]): WorkLook['changed'] {
  const files = [...new Set(changes.flatMap(row => (row.paths as string[]).map(shortPath)))];
  return files.length ? { files, added: changes.reduce((sum, row) => sum + (row.lines?.added ?? 0), 0), removed: changes.reduce((sum, row) => sum + (row.lines?.removed ?? 0), 0) } : null;
}

const inScene = (text: string) => text.split('\n').map(line => line.trimEnd()).filter(Boolean).map(line => line.length > longestSceneLine ? `${line.slice(0, longestSceneLine - 1)}…` : line);

/** What the agent has in front of it: its newest change, or the end of what its newest command printed. */
function sceneOf(rows: Json[]): LookScene | null {
  for (const row of rows.toReversed()) {
    const id = String(row.key), tone = row.trouble ? 'danger' as const : 'neutral' as const;
    if (row.type !== 'call' || !row.output) continue;
    if (row.activity === 'change') {
      const lines = inScene(row.output).filter(line => /^[+-]/.test(line));
      if (lines.length) return { id, kind: 'change', title: row.paths[0] ? shortPath(row.paths[0]) : oneLine(row.words.what), lines: lines.slice(-sceneLines), tone };
    } else if (row.command) return { id, kind: 'output', title: oneLine(row.command), lines: inScene(row.output).slice(-sceneLines), tone };
  }
  return null;
}

/** Whether the agent stops now to go on with what a person said. */
const correcting = (detail: Json): boolean => ['asking', 'stopping'].includes(detail.correction?.state);

/** What people told these agents, with a correction that is still on its way or did not arrive. */
export function toldIn(detail: Json, viewer: Viewer): LookLine[] {
  const { correction } = detail, notes = (detail.personNotes ?? []) as Json[];
  const underway = correction && !notes.some(note => note.text === correction.note) ? [{ at: correction.requestedAt, by: correction.by, name: correction.name, text: correction.note }] : [];
  const lost = correction?.state === 'failed' ? [line({ id: `f${correction.settledAt}`, at: when(correction.settledAt), kind: 'note', tone: 'danger', text: oneLine(`This did not reach the agent. ${correction.reason}`) })] : [];
  return [...lost, ...[...notes, ...underway].map(({ at, by, name, text }: Json) => line({ id: `t${at}${by}`, at: when(at), kind: 'told', by: by && by === viewer?.id ? '' : String(name || 'Someone'), text: String(text) }))];
}

/** What Runs did, from their transcripts: their lines, what the last one is at with the step of its plan while it works, and what they changed. */
export function doneIn(runs: { id: string; entries: Json[]; ended: number | null }[]): Pick<WorkLook, 'lines' | 'now' | 'plan' | 'scene' | 'changed'> {
  const told = runs.map(({ id, entries, ended }) => {
    const { items, plan } = foldTranscript(entries, { known: null });
    return { id, entries, items: items as Json[], plan, working: ended === null, rows: actionLines(items, ended ?? Date.now(), { working: ended === null }) as Json[] };
  });
  const last = told.at(-1), calls = new Map(last?.items.filter(item => item.type === 'tool').map(item => [item.id, item]));
  return {
    lines: told.flatMap(({ id, rows }) => rows.flatMap(lineOf).map(said => ({ ...said, id: `${id}-${said.id}` }))),
    now: last?.working ? oneLine(latestOutput(last.entries, calls)?.what ?? '') : '', plan: last?.working ? planStep(last.plan as never) : null,
    scene: sceneOf(everyLine(last?.rows ?? []) as Json[]),
    changed: filesOf(told.flatMap(({ rows }) => changedIn(everyLine(rows) as Json[]))),
  };
}

/** What becomes of a person's words about this Work Item, as it stands now. */
export function sayTo(detail: Json, { question, viewer }: { question: WorkView['question']; viewer: Viewer }): SayTo {
  const { state, ownWork } = detail.item;
  if (!viewer || viewer.role === 'viewer' || (ownWork && !ownWork.handedOverAt)) return '';
  if (question) return 'answer';
  if (correcting(detail)) return 'later';
  if (['needs_human', 'stale'].includes(state)) return detail.takeOver?.state === 'taken_over' ? '' : 'retry';
  if (state === 'awaiting_review') return 'back';
  if (takeControlOffer(detail, viewer)?.enabled) return 'correct';
  return ['queued', 'leased', 'active'].includes(state) ? 'note' : '';
}

/** Looks over the shoulder of agents. It keeps the transcript of the Runs it looked at last and reads on from there. */
export class Looks {
  #courses = new Map<string, Course>();

  /** What a Run did, read on from the last look. A Run without a transcript has none. */
  async entries(unfold: Unfold, id: string, run: Json): Promise<Json[]> {
    return this.#entries(unfold, id, run).catch(error => { if (error instanceof UnfoldError && error.status === 404) return []; throw error; });
  }

  async #entries(unfold: Unfold, id: string, run: Json): Promise<Json[]> {
    const key = `${unfold.base} ${id} ${run.id}`, course = this.#courses.get(key) ?? { after: 0, entries: [], whole: false };
    this.#courses.delete(key);
    this.#courses.set(key, course);
    for (const old of [...this.#courses.keys()].slice(0, -coursesKept)) this.#courses.delete(old);
    for (let page = 0; page < pagesAtOnce && !course.whole; page += 1) {
      const answer = await unfold.get(`/api/ploeg/work-items/${id}/runs/${run.id}/transcript?after=${course.after}`) as Json;
      const fresh = (answer.entries as Json[]).filter(entry => entry.seq > course.after);
      course.entries = [...course.entries, ...fresh].slice(-entriesKept);
      course.after = fresh.at(-1)?.seq ?? course.after;
      if (answer.hasMore && fresh.length) continue;
      course.whole = run.state !== 'running';
      break;
    }
    return course.entries;
  }

  async read(unfold: Unfold, detail: Json, listed: Json | undefined, viewer: Viewer): Promise<WorkLook> {
    const id = String(detail.item.id), runs = runsLookedAt(detail), run = runs.at(-1), working = run?.state === 'running';
    const { title, page, state, tone, team, sentence, next, change, pullRequest, checks, reviewable, question, spent } = workView(detail, listed, { viewer, page: `${unfold.base}/#ploeg-work-items/${id}`, workspace: { state: 'no-branch', note: '' }, ownStep: null, steps: [] });
    const read = await Promise.all(runs.map(async one => ({ id: String(one.id), ended: one.state === 'running' ? null : when(one.finishedAt), entries: await this.entries(unfold, id, one) })));
    const { lines, ...done } = doneIn(read);
    const stands = correcting(detail) ? { state: 'Takes in what you said', tone: 'accent' as const, sentence: 'The agent stops at a safe point and goes on with what you said.', next: '' } : { state, tone, sentence, next };
    return {
      id, title, page, ...stands, team, change, pullRequest, checks, reviewable, question, spent,
      working, role: String(run?.role ?? ''), since: working ? when(run.startedAt) : 0, ...done,
      lines: [...lines, ...toldIn(detail, viewer)].toSorted((a, b) => a.at - b.at).slice(-linesShown), say: sayTo(detail, { question, viewer }),
    };
  }
}

const readDetail = (unfold: Unfold, id: string): Promise<Json> => unfold.get(`/api/ploeg/work-items/${encodeURIComponent(id)}`) as Promise<Json>;
const agree = (unfold: Unfold, { message, perform }: WorkPlan) => perform(((path, body, agreed) => unfold.post(path, body, agreed)) as SendChange, confirmationFor(message), randomUUID());

function planOf(detail: Json, say: SayTo, text: string, questionId: string): WorkPlan {
  const demo = Boolean(detail.demo);
  if (say === 'correct') return correctPlan(detail, text, demo);
  if (say === 'note') return notePlan(detail, text, demo);
  if (say === 'back') return planned(detail, 'send-back', text, '');
  if (say === 'answer' || say === 'retry') return planned(detail, say, text, questionId);
  throw new Error(say === 'later' ? 'The agent still takes in what you said before. Say this once it goes on.' : 'Nobody works on this now, so nobody would read it.');
}

/** Says something to the agents of a Work Item, in the way that reaches them as it stands now. */
export async function sayToAgents(unfold: Unfold, id: string, text: string, questionId: string, viewer: Viewer): Promise<{ said: string }> {
  const words = text.trim(), detail = await readDetail(unfold, id);
  if (!words) throw new Error('Write something first.');
  const { question } = workView(detail, undefined, { viewer, page: '', workspace: { state: 'no-branch', note: '' }, ownStep: null, steps: [] });
  return { said: (await agree(unfold, planOf(detail, sayTo(detail, { question, viewer }), words, questionId))).said };
}

/** Tells every agent of a project something. The project keeps it first, so that work which starts meanwhile has it too. */
export async function tellProject(unfold: Unfold, id: string, text: string): Promise<{ said: string; told: string[] }> {
  const words = text.trim(), path = `/api/client-projects/${encodeURIComponent(id)}`;
  if (!words) throw new Error('Write something first.');
  if (words.length > longestForAll) throw new Error(`Keep it under ${longestForAll} characters: every agent reads it before it starts.`);
  await unfold.post(`${path}/notes`, { text: words });
  const { work } = await unfold.get(path) as Json;
  const running = projectWork(work as never).find(({ key }) => key === 'working')!.items.filter((item: Json) => item.state !== 'own_work') as Json[];
  const answers = await Promise.allSettled(running.map(async item => { await agree(unfold, notePlan(await readDetail(unfold, item.id), words, false)); return String(item.id); }));
  const told = answers.flatMap(answer => answer.status === 'fulfilled' ? [answer.value] : []), missed = answers.length - told.length;
  return { told, said: missed ? `The project keeps it, but ${missed} of ${answers.length} at work could not be told.` : '' };
}
