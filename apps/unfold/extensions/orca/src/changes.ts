import type { Unfold } from '../shared/extensions/acp-agent/lib/unfold.mjs';
import { actionLines, everyLine } from '../shared/public/core/action-lines.js';
import { opening } from '../shared/public/core/agent-text.js';
import { briefOf } from '../shared/public/core/brief-conditions.js';
import { foldTranscript } from '../shared/public/core/run-transcript.js';
import { defaultDocPaths, defaultTestPaths, matcherOf } from '../shared/src/cards/file-rules.ts';
import type { AskedCondition, Change, ChangedFile, ChangeLine, ChangePlace, ChangeReason, ChangeShown, LookHere, WorkChange } from './contract.ts';
import { sayTo, toldIn, type Looks } from './look.ts';
import { workView, type Viewer } from './work.ts';
import type { BranchChange, BranchFile, Workspaces } from './workspaces.ts';

type Json = Record<string, any>;
type Place = Omit<ChangePlace, 'reason'>;
/** A change to files that an agent made in its session, with what led to it. `lines` are the lines it added, without the space around them. */
type Edit = ChangeReason & { paths: string[]; lines: Set<string> };

const placesShown = 300;
const linesOfPlace = 240;
const charactersOfLine = 400;
/** What the app takes in one answer is 1 MiB, and the lines are most of it. */
const charactersShown = 600_000;
const longestSaid = 700;
const longestWalkedFile = 3_000;
const pieceOfPicture = 720_000;
const largestPicture = 12_000_000;
const picturesKept = 6;

const isTest = matcherOf('test paths', defaultTestPaths), isText = matcherOf('document paths', defaultDocPaths);
const isMade = matcherOf('made paths', ['*.lock', '*-lock.json', '*-lock.yaml', '*.lockb', 'npm-shrinkwrap.json', 'go.sum', '*.min.js', '*.min.css', '*.map', '*.snap', '*.pb.go', '**/dist/**', '**/vendor/**', '**/node_modules/**', '**/__snapshots__/**']);
const reading: ChangedFile['kind'][] = ['code', 'test', 'text', 'made'];
const when = (value: unknown): number => Date.parse(String(value ?? '')) || 0;
const plain = (text: unknown): string => String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const saysSomething = (line: string): boolean => /[\p{L}\p{N}]/u.test(line);
const samePath = (path: string, of: string): boolean => of === path || of.endsWith(`/${path}`);

function kindOf({ path, text, added, removed }: BranchFile): ChangedFile['kind'] {
  if (!text || isMade(path) || added + removed > longestWalkedFile) return 'made';
  return isTest(path) ? 'test' : isText(path) ? 'text' : 'code';
}

const lineKinds: Record<string, ChangeLine['kind']> = { '+': 'is', '-': 'was', ' ': 'around' };
const cutLine = (text: string): string => text.length > charactersOfLine ? `${text.slice(0, charactersOfLine - 1)}…` : text;

/** The changed places of a patch, in the order Git gives them. */
export function placesOf(patch: string): Place[] {
  const places: (Place & { all: ChangeLine[] })[] = [];
  let path = '', ofFile = 0, place: (typeof places)[number] | null = null, number = 0;
  for (const line of patch.split('\n')) {
    const starts = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(line);
    if (line.startsWith('diff --git ')) { path = ''; ofFile = 0; place = null; }
    else if (starts) {
      number = Number(starts[1]);
      places.push(place = { id: `${path}:${ofFile++}`, path, at: 0, lines: [], cut: 0, all: [] });
    } else if (!place) path = /^(?:---|\+\+\+) [ab]\/(.+?)\t?$/.exec(line)?.[1] ?? path;
    else {
      const kind = lineKinds[line[0] ?? ''];
      if (!kind) continue;
      if (kind !== 'was' && (!place.at || (kind === 'is' && !place.all.some(one => one.kind === 'is')))) place.at = number;
      if (kind !== 'was') number++;
      place.all.push({ kind, text: cutLine(line.slice(1)) });
    }
  }
  return places.map(({ all, ...one }) => ({ ...one, at: one.at || 1, lines: all.slice(0, linesOfPlace), cut: Math.max(0, all.length - linesOfPlace) }));
}

/** Every change the agents made to files, oldest first, with what the agent said before it and the words of a person that its Run went on with. */
export function editsIn(runs: { startedAt: number; ended: number; entries: Json[] }[], told: { by: string; text: string; at: number }[]): Edit[] {
  return runs.flatMap(({ startedAt, ended, entries }, index) => {
    const since = runs[index - 1]?.startedAt ?? 0;
    const words = told.findLast(({ at }) => at > since && at <= startedAt) ?? null;
    let said = '';
    return (everyLine(actionLines(foldTranscript(entries, { known: null }).items, ended, { working: false })) as Json[]).flatMap(row => {
      if (row.type === 'said') said = opening(row.text, longestSaid);
      if (row.type !== 'call' || row.activity !== 'change' || row.trouble) return [];
      const added = String(row.output).split('\n').filter(line => line.startsWith('+')).map(line => line.slice(1).trim());
      return [{ said, told: words, paths: row.paths as string[], lines: new Set(added.filter(saysSomething)) }];
    });
  });
}

/** What led to a place: the newest change that wrote one of its lines, or the only one its file had. */
export function reasonFor({ path, lines }: Pick<ChangePlace, 'path' | 'lines'>, edits: readonly Edit[]): ChangeReason | null {
  const here = edits.filter(({ paths }) => paths.some(of => samePath(path, of)));
  const written = lines.filter(({ kind, text }) => kind === 'is' && saysSomething(text)).map(({ text }) => text.trim());
  const edit = here.findLast(one => written.some(text => one.lines.has(text))) ?? (here.length === 1 ? here[0] : undefined);
  return edit && (edit.said || edit.told) ? { said: edit.said, told: edit.told } : null;
}

/** The order people read a change in: code before its tests, tests before documents, and within those what needs a look first, then as the agent went about it. */
function inReadingOrder(files: ChangedFile[], look: LookHere[], edits: readonly Edit[]): ChangedFile[] {
  const flagged = new Set(look.flatMap(({ paths }) => paths));
  const firstEdit = (path: string) => { const at = edits.findIndex(({ paths }) => paths.some(of => samePath(path, of))); return at < 0 ? edits.length : at; };
  return files.toSorted((a, b) => reading.indexOf(a.kind) - reading.indexOf(b.kind) || Number(flagged.has(b.path)) - Number(flagged.has(a.path)) || firstEdit(a.path) - firstEdit(b.path) || a.path.localeCompare(b.path));
}

/** The conditions of the task, each with how it shows, and those only the agents name after them. */
export function askedOf(detail: Json, proof: Json | null): AskedCondition[] {
  const proven = ((proof?.criteria ?? []) as Json[]).map(({ doneWhen, proof: how, where, result, note, picture }) => ({ text: String(doneWhen), proof: String(how ?? ''), where: String(where ?? ''), result: (result ?? '') as AskedCondition['result'], note: String(note ?? ''), picture: String(picture ?? '') }));
  const conditions = briefOf(detail.item.descriptionMarkdown || detail.item.description).conditions as string[];
  const left = [...proven];
  const asked = conditions.map(text => {
    const at = left.findIndex(one => plain(one.text) === plain(text));
    return at < 0 ? { text, proof: '', where: '', result: '' as const, note: '', picture: '' } : left.splice(at, 1)[0]!;
  });
  return [...asked, ...left];
}

function shownOf(answer: Json | null): ChangeShown | null {
  const proof = answer?.proof;
  if (!proof) return null;
  return { commit: String(proof.commit), before: String(proof.before ?? ''), after: String(proof.after ?? ''), film: Boolean(proof.film), making: proof.state === 'making', current: answer.current !== false };
}

function fitting(places: ChangePlace[]): ChangePlace[] {
  let characters = 0;
  return places.slice(0, placesShown).filter(({ lines }) => (characters += lines.reduce((sum, { text }) => sum + text.length + 40, 200)) <= charactersShown);
}

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);

/** Reads what a Work Item changes, for a person who walks through it before it goes in. */
export class Changes {
  #workspaces: Pick<Workspaces, 'change'>;
  #looks: Pick<Looks, 'entries'>;
  #log: (message: string) => void;
  #pictures = new Map<string, Promise<{ type: string; bytes: Buffer }>>();

  constructor(workspaces: Pick<Workspaces, 'change'>, looks: Pick<Looks, 'entries'>, log: (message: string) => void) {
    this.#workspaces = workspaces;
    this.#looks = looks;
    this.#log = log;
  }

  async read(unfold: Unfold, detail: Json, listed: Json | undefined, viewer: Viewer, change: Change | null): Promise<WorkChange> {
    const id = String(detail.item.id), aside = (what: string) => (error: unknown) => { this.#log(`${what}: ${messageOf(error)}`); return null; };
    const { title, page, repository, branch, change: account, notDone, pullRequest, checks, reviewable, question } = workView(detail, listed, { viewer, page: unfold.workItemLink(id), workspace: { state: 'no-branch', note: '' }, ownStep: null, steps: [] });
    const [found, first, shown, edits] = await Promise.all([
      this.#branch(change),
      (unfold.get(`/api/ploeg/work-items/${id}/look-first`) as Promise<Json>).catch(aside('Where to look first was not read')),
      (unfold.get(`/api/ploeg/work-items/${id}/change-proof`) as Promise<Json>).catch(aside('The pictures of the change were not read')),
      this.#edits(unfold, detail, viewer).catch(aside('What led to the change was not read')),
    ]);
    const look = ((first?.points ?? []) as Json[]).map(({ title: heading, detail: more, paths }) => ({ title: String(heading), detail: String(more ?? ''), paths: (paths as Json[]).map(({ path }) => String(path)) }));
    const files = inReadingOrder(found.files.map(({ text: _text, ...file }) => file), look, edits ?? []);
    const order = new Map(files.map(({ path }, index) => [path, index]));
    const all = found.places.toSorted((a, b) => order.get(a.path)! - order.get(b.path)!).map(place => ({ ...place, reason: reasonFor(place, edits ?? []) }));
    const places = fitting(all);
    return {
      id, title, page, repository, branch, change: account, notDone, pullRequest, checks, reviewable,
      project: found.project, into: change?.baseBranch ?? '', commit: found.commit, files, places, left: all.length - places.length, problem: found.problem,
      asked: askedOf(detail, shown?.proof ?? null), look, shown: shownOf(shown), say: sayTo(detail, { question, viewer }),
    };
  }

  /** A piece of a picture of the change, small enough for one answer to the app. */
  async picture(unfold: Unfold, { id, commit, name, from }: { id: string; commit: string; name: string; from: number }): Promise<{ type: string; data: string; next: number }> {
    if (!/^[1-9][0-9]{0,19}$/.test(id) || !/^[0-9a-f]{7,64}$/.test(commit) || !/^(?:before|after|criterion-[1-9][0-9]{0,2})$/.test(name)) throw new Error('There is no such picture.');
    const path = `/api/ploeg/work-items/${id}/change-proof/${commit}/${name}`, key = `${unfold.base}${path}`;
    const picture = this.#pictures.get(key) ?? unfold.file(path);
    this.#pictures.delete(key);
    this.#pictures.set(key, picture);
    for (const old of [...this.#pictures.keys()].slice(0, -picturesKept)) this.#pictures.delete(old);
    const { type, bytes } = await picture.catch(error => { this.#pictures.delete(key); throw error; });
    if (!type.startsWith('image/') || bytes.length > largestPicture) throw new Error('This picture cannot be shown here.');
    const end = from + pieceOfPicture;
    return { type, data: bytes.subarray(from, end).toString('base64'), next: end < bytes.length ? end : 0 };
  }

  async #branch(change: Change | null): Promise<{ project: string; commit: string; files: (ChangedFile & { text: boolean })[]; places: Place[]; problem: string }> {
    const nothing = { project: '', commit: '', files: [], places: [] };
    if (!change?.branchExists) return { ...nothing, problem: 'No agent pushed a branch for this work yet.' };
    try {
      const read: BranchChange = await this.#workspaces.change(change);
      const files = read.files.map(file => ({ ...file, kind: kindOf(file) }));
      return { project: read.project, commit: read.commit, files, places: placesOf(await read.patch(files.filter(({ kind }) => kind !== 'made'))), problem: '' };
    } catch (error) { return { ...nothing, problem: messageOf(error) }; }
  }

  async #edits(unfold: Unfold, detail: Json, viewer: Viewer): Promise<Edit[]> {
    const id = String(detail.item.id);
    const runs = ((detail.runs ?? []) as Json[]).filter(run => !run.shadow && run.startedAt && run.writes !== false).toSorted((a, b) => when(a.startedAt) - when(b.startedAt));
    const told = toldIn(detail, viewer).filter(({ kind }) => kind === 'told').map(({ by, text, at }) => ({ by, text, at })).toSorted((a, b) => a.at - b.at);
    return editsIn(await Promise.all(runs.map(async run => ({ startedAt: when(run.startedAt), ended: when(run.finishedAt) || Date.now(), entries: await this.#looks.entries(unfold, id, run) }))), told);
  }
}
