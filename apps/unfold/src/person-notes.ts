import { fromCoordinator } from './coordination/words.ts';
import type { PloegDetail, PloegQuestion } from './ploeg.ts';
import { plainRedactedText } from './redaction.ts';

/** What a person said about a Work Item after its task was written. `by` is the Unfold account id, null when another consumer sent it; `waiting` is true while no Run has read it. */
export type PersonNote = { at: string; by: string | null; text: string; waiting?: true };

/** What Unfold adds to a correction, because the fresh agent finds the work a person objects to on its branch. */
export const correctionBriefing = 'A person stopped the Run before you to say this. Its work is on the branch: keep what fits these words, and undo what goes against them, also when it was committed.';

/** The share of the room for a whole task that what people said later may take, how long what a running or an ended Run was told is kept, how long a note waits for a Run that reads it, and how many Runs and Work Items are remembered. */
export const personNoteLimits = Object.freeze({ share: 0.5, runningMs: 30_000, endedMs: 60 * 60_000, waitingMs: 24 * 60 * 60_000, remembered: 500 });

const heading = /^### (.+) \(round \d+\)\n\n/m;
const opening = /^A person \(([^)\n]{1,300})\) left this instruction for the Work Item on (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})Z:\n\n/;
const cut = /(?:\n\n_\((?:truncated|\d+ further findings omitted: [^\n]*)\)_)+\s*$/;
const field = (value: unknown, key: string): unknown => value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined;
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
/** Who answered a question, when that was a person: in Unfold, or in a comment on the tracker task (Ploeg ADR-0121). */
const people = new Set(['person', 'tracker']);
const account = (actor: string): string | null => /^operator:[^:]+:(.+)$/.exec(actor)?.[1] ?? null;

function words(text: string): string {
  const whole = text.replace(cut, ' …').trim();
  return whole.endsWith(correctionBriefing) ? whole.slice(0, -correctionBriefing.length).trim() : whole;
}

/**
 * The notes at the top of a Run's briefing. Ploeg puts them before anything an agent wrote (Ploeg ADR-0124), so reading
 * stops at the first other section: an agent that writes a note's heading in its report never speaks for a person.
 */
function briefed(findings: string): PersonNote[] {
  const [, ...sections] = findings.split(heading);
  const notes: PersonNote[] = [];
  for (let index = 0; index + 1 < sections.length && sections[index] === 'operator note'; index += 2) {
    const said = opening.exec(sections[index + 1]);
    if (!said) break;
    const text = words(sections[index + 1].slice(said[0].length));
    if (text) notes.push({ at: `${said[2]}T${said[3]}:00.000Z`, by: account(said[1]), text });
  }
  return notes;
}

function caughtUp(change: unknown): PersonNote[] {
  const text = field(change, 'untrusted'), at = Date.parse(String(field(change, 'at')));
  if (field(change, 'kind') !== 'operator_note' || typeof text !== 'string' || !text.trim() || !Number.isFinite(at)) return [];
  return [{ at: new Date(at).toISOString(), by: account(/^A person \(([^)\n]{1,300})\)/.exec(String(field(change, 'summary')))?.[1] ?? ''), text: words(text) }];
}

const cutShort = (text: string, whole: string) => text.endsWith('…') && whole.startsWith(text.slice(0, -1).trimEnd());
const same = (a: PersonNote, b: PersonNote) => a.by === b.by && (a.text === b.text || cutShort(a.text, b.text) || cutShort(b.text, a.text));

/** Adds `more` to `notes` without the ones already there, newest first. */
export function withNotes(notes: readonly PersonNote[], more: readonly PersonNote[]): PersonNote[] {
  return more.reduce<PersonNote[]>((all, note) => all.some(known => same(known, note)) ? all : [...all, note], [...notes]).sort((a, b) => b.at.localeCompare(a.at));
}

/** What people said to the agents of a Work Item, newest first, from Ploeg's record of what one Run was told (`GET /api/v1/operator/runs/{id}/briefing`): at its start, and while it worked. */
export function personNotes(briefing: unknown): PersonNote[] {
  const findings = field(field(field(briefing, 'findings'), 'untrusted'), 'text');
  const later = list(field(briefing, 'catchUps')).flatMap(entry => list(field(entry, 'changes'))).flatMap(caughtUp);
  return withNotes(typeof findings === 'string' ? briefed(findings) : [], later);
}

const clip = (text: string, room: number) => text.length > room ? `${text.slice(0, room - 1)}…` : text;

type Asked = Pick<PloegQuestion, 'to' | 'text' | 'answer' | 'answeredBy'>;
const answered = (questions: readonly Asked[]) => questions.filter(question => question.to === 'person' && question.answer && people.has(question.answeredBy ?? '') && !fromCoordinator(question.answer)).toReversed();

/** Everything a person asked for after the task was written, newest first and one line each: their notes, then their answers to an agent's question. */
export function askedSince(notes: readonly PersonNote[], questions: readonly Asked[] = []): string[] {
  const line = (text: string) => text.replace(/\s+/g, ' ').trim();
  return [...notes.map(note => line(note.text)), ...answered(questions).map(question => `In answer to "${line(question.text)}": ${line(question.answer!)}`)];
}

/** What people themselves wrote after the task was written, their notes and then their answers, without the questions agents asked. */
export function wordsSince(notes: readonly PersonNote[], questions: readonly Asked[] = []): string[] {
  return [...notes.map(note => note.text), ...answered(questions).map(question => question.answer!)];
}

/** How a model is told what people asked for since. Small models read other wordings as words of a person about the work, and call an agent off its task for doing them; measured in docs/research/2026-12-25-measuring-a-decider.md. */
export const askedSinceWords = 'What a person asked for since, which the Work Item asks for too:';

/**
 * The task as it stands now: its description, then what people asked for since. Of a text longer than `limit` the
 * description keeps at least half the room, and what was asked first drops out first.
 */
export function taskNow(description: string, since: readonly string[], limit = Infinity): string {
  const asked = description.trim();
  if (!since.length) return clip(asked, limit);
  const said = `${askedSinceWords} ${since.join(' / ')}`;
  const room = Math.floor(Math.max(limit * personNoteLimits.share, limit - asked.length - 1));
  const kept = clip(said, room);
  return [clip(asked, limit - kept.length - 1), kept].filter(Boolean).join('\n');
}

/**
 * Reads what people said about a Work Item after its task was written. Ploeg gives every note to every later Run, so the
 * newest Run that started was told all of them; a note no Run has read yet is remembered from when it was sent through
 * this Unfold. A Ploeg that does not tell gives none, and never keeps the Work Item from being read.
 */
export class PersonNotesReader {
  private readonly briefing: (runId: string) => Promise<unknown>;
  private readonly now: () => number;
  private readonly told = new Map<string, { until: number; notes: PersonNote[] | null }>();
  private readonly sent = new Map<string, PersonNote[]>();

  /** `briefing` reads Ploeg's record of what one Run was told, and answers null when this Ploeg keeps or shows none. */
  constructor(briefing: (runId: string) => Promise<unknown>, now: () => number = Date.now) { this.briefing = briefing; this.now = now; }

  /** Remembers a note Ploeg accepted until a Run has read it. */
  said(workItemId: string, by: string, text: string): void {
    const note = { at: new Date(this.now()).toISOString(), by, text: words(plainRedactedText(text)) };
    if (note.text) remember(this.sent, workItemId, withNotes([note], this.waiting(workItemId)));
  }

  /** What people said about this Work Item, newest first. */
  async of(detail: Pick<PloegDetail, 'item' | 'runs'>): Promise<PersonNote[]> {
    const newest = detail.runs.filter(run => run.startedAt !== null).sort((a, b) => a.startedAt!.localeCompare(b.startedAt!)).at(-1);
    const told = newest ? await this.toldTo(newest.id, newest.state === 'finished') : [];
    const readUntil = newest && told ? Date.parse(newest.startedAt!) : 0;
    const waiting = this.waiting(detail.item.id).filter(note => Date.parse(note.at) > readUntil);
    return withNotes(told ?? [], told ? waiting.map(note => ({ ...note, waiting: true as const })) : waiting).filter(note => !fromCoordinator(note.text));
  }

  private waiting(workItemId: string): PersonNote[] { return (this.sent.get(workItemId) ?? []).filter(note => Date.parse(note.at) > this.now() - personNoteLimits.waitingMs); }

  private async toldTo(runId: string, ended: boolean): Promise<PersonNote[] | null> {
    const known = this.told.get(runId);
    if (known && known.until > this.now()) return known.notes;
    try {
      const briefing = await this.briefing(runId);
      const notes = briefing === null ? null : personNotes(briefing);
      remember(this.told, runId, { until: this.now() + (ended ? personNoteLimits.endedMs : personNoteLimits.runningMs), notes });
      return notes;
    } catch { return known?.notes ?? null; }
  }
}

function remember<T>(kept: Map<string, T>, key: string, value: T): void {
  kept.delete(key);
  kept.set(key, value);
  if (kept.size > personNoteLimits.remembered) kept.delete(kept.keys().next().value!);
}
