import { actionLines, everyLine } from '../core/action-lines.js';
import { spokenLine } from '../core/action-words.js';
import { handOverNote } from '../core/hand-over.js';
import { runFailure } from '../core/states.js';
import { foldTranscript } from '../core/run-transcript.js';

const toMs = value => { const at = typeof value === 'number' ? value : Date.parse(value ?? ''); return Number.isFinite(at) ? at : null; };

function callText({ trouble, words, command, paths }) {
  const did = command && words.mono ? words.did : spokenLine(words);
  return [trouble ? 'FAILED' : '', did, command ? `$ ${command}` : paths.join(' ')].filter(Boolean).join(' ');
}

/**
 * The log of a Work Item as plain text, to copy or download: one line per thing an agent did with its date and time, output
 * indented under it, and why a Run failed.
 * @param {object} detail A Ploeg Work Item detail.
 * @param {Map<string, object>|null} transcripts The view's transcript state per Run.
 * @returns {string}
 */
export function logText(detail, transcripts) {
  const stamp = at => at === null ? '' : new Date(at).toISOString();
  const indent = text => text.split('\n').map(line => `    ${line}`).join('\n');
  const parts = [`Work Item ${detail.item.id}: ${detail.item.title}`];
  const started = [...(detail.runs ?? [])].filter(run => run.startedAt).sort((a, b) => toMs(a.startedAt) - toMs(b.startedAt));
  for (const run of started) {
    parts.push('', `== ${run.role || 'agent'} · Run ${run.id} · ${stamp(toMs(run.startedAt))} to ${stamp(toMs(run.finishedAt)) || 'now'}`);
    const entry = transcripts?.get(String(run.id));
    if (!entry?.data?.available) parts.push('No log was recorded.');
    else for (const row of everyLine(actionLines(foldTranscript(entry.entries ?? [], { known: null }).items, null))) {
      const text = row.type === 'call' ? callText(row) : String(row.text ?? '').replace(/\s+/g, ' ').trim();
      parts.push(`${stamp(row.at)} ${text}`);
      if (row.output) parts.push(indent(row.output));
    }
    const failure = runFailure(run);
    if (failure || run.outcome === 'stuck') parts.push(`${stamp(toMs(run.finishedAt))} FAILED ${failure?.label ?? 'The agent got stuck'}`, ...[run.stuckReason, handOverNote(run, detail.runs)].filter(Boolean).map(indent));
  }
  return `${parts.join('\n')}\n`;
}
