import type { Unfold } from '../shared/extensions/acp-agent/lib/unfold.mjs';
import { opening, wholeTexts } from '../shared/public/core/agent-text.js';
import type { WorkStep } from './contract.ts';

type Json = Record<string, any>;
type Course = { run: string; after: number; entries: Json[] };

const entriesKept = 300;
const pagesAtOnce = 10;
const stepsShown = 8;
const longestStep = 200;
const oneLine = (text: unknown, max = longestStep) => { const line = String(text ?? '').replace(/\s+/g, ' ').trim(); return line.length > max ? `${line.slice(0, max - 1)}…` : line; };

/** What an agent did last, from its transcript: what it said, and each tool call once with the state it is in now. */
export function stepsOf(entries: Json[]): WorkStep[] {
  const steps = new Map<string, WorkStep>();
  for (const entry of wholeTexts(entries as never) as Json[]) {
    const { kind, seq } = entry, at = Date.parse(entry.at) || 0;
    if (['message', 'thought', 'stage'].includes(kind)) {
      const text = opening(entry.text ?? '', longestStep);
      if (text) steps.set(`e${seq}`, { id: `e${seq}`, at, text, tone: 'neutral' });
    } else if (kind === 'tool_call') {
      const id = `c${entry.toolCallId}`, before = steps.get(id);
      const text = oneLine(entry.toolKind === 'execute' && entry.input ? entry.input : entry.title || entry.input) || before?.text || 'Tool call';
      steps.set(id, { id, at: before?.at ?? at, text, tone: entry.status === 'failed' ? 'danger' : 'neutral' });
    }
  }
  return [...steps.values()].slice(-stepsShown);
}

/** Follows the transcript of the Run a panel looks at, from where the last read ended. */
export class Steps {
  #course: Course = { run: '', after: 0, entries: [] };

  /** The last steps of the Work Item's running Run, or none when no Run works or keeps a transcript. */
  async read(unfold: Unfold, detail: Json): Promise<WorkStep[]> {
    const id = String(detail.item.id), run = (detail.runs ?? []).findLast((entry: Json) => entry.state === 'running' && !entry.shadow);
    if (!run) return [];
    const name = `${unfold.base} ${id} ${run.id}`;
    if (this.#course.run !== name) this.#course = { run: name, after: 0, entries: [] };
    const course = this.#course;
    for (let page = 0; page < pagesAtOnce; page += 1) {
      const answer = await unfold.get(`/api/ploeg/work-items/${id}/runs/${run.id}/transcript?after=${course.after}`) as Json;
      const fresh = (answer.entries as Json[]).filter(entry => entry.seq > course.after);
      course.entries = [...course.entries, ...fresh].slice(-entriesKept);
      course.after = fresh.at(-1)?.seq ?? course.after;
      if (!answer.hasMore || !fresh.length) break;
    }
    return stepsOf(course.entries);
  }
}
