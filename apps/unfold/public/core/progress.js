const text = value => typeof value === 'string' ? value.trim() : '';
const amount = value => typeof value === 'number' && Number.isFinite(value);

/** A running clock for elapsed seconds: "0:07", "12:05", "1:02:03". Empty for a missing value. */
export function elapsedClock(seconds) {
  if (!amount(seconds)) return '';
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

/** Lines added and removed per file in a unified diff, keyed by the file's new path. */
export function patchCounts(patch) {
  const files = new Map();
  let current = null;
  for (const line of String(patch || '').split('\n')) {
    const header = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
    if (header) { current = header[2]; files.set(current, { added: 0, removed: 0 }); continue; }
    if (!current || line.startsWith('+++') || line.startsWith('---')) continue;
    if (line.startsWith('+')) files.get(current).added++;
    else if (line.startsWith('-')) files.get(current).removed++;
  }
  return files;
}

/** The files a session's diff artifacts describe, with before and after text when the runtime kept them. */
export function changedFiles(session) {
  const files = new Map();
  for (const artifact of session?.artifacts || []) {
    if (artifact?.kind !== 'diff') continue;
    let parsed = null;
    try { parsed = JSON.parse(artifact.content); } catch {}
    if (Array.isArray(parsed)) {
      for (const entry of parsed) if (entry && typeof entry.file === 'string') files.set(entry.file, { file: entry.file, added: Number(entry.additions) || 0, removed: Number(entry.deletions) || 0, ...(typeof entry.before === 'string' ? { before: entry.before } : {}), ...(typeof entry.after === 'string' ? { after: entry.after } : {}), artifactId: artifact.id });
    } else {
      for (const [file, counts] of patchCounts(artifact.content)) files.set(file, { file, ...counts, artifactId: artifact.id });
    }
  }
  return [...files.values()];
}

/** The verdict a reading Run wrote in its own text, when its record has none: `VERDICT: approve` or a JSON `"verdict"`. */
export function transcriptVerdict(events, runId) {
  const said = (events || []).filter(event => event?.type === 'message' && event.runId === runId && event.data?.role !== 'operator').map(event => String(event.data?.text ?? '')).join('');
  const found = [...said.matchAll(/"verdict"\s*:\s*"(approve|request_changes|inconclusive)"|VERDICT:\s*(approve|request_changes|inconclusive)/gi)].at(-1);
  return found ? (found[1] || found[2]).toLowerCase() : null;
}

const previewLength = 160;
const tableLine = /^\|.*\||^:?-+:?\s*\|[\s|:-]*$/;
const blockMarker = /^(?:>\s?)*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d{1,9}[.)]\s+)?/;

function plainInline(line) {
  return line
    .replace(/!?\[([^\]\n]*)\]\([^)\s]*\)/g, '$1')
    .replace(/<(https?:\/\/[^>\s]+)>/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/(\*\*|__|~~)(?=\S)([^\n]*?\S)\1/g, '$2')
    .replace(/(^|[^\p{L}\p{N}])[*_](?=\S)([^*_\n]*?\S)[*_](?![\p{L}\p{N}])/gu, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1');
}

function shorten(text) {
  if (text.length <= previewLength) return text;
  const sentence = /^.{40,}?[.!?](?=\s|$)/.exec(text.slice(0, previewLength))?.[0];
  if (sentence) return sentence;
  const cut = text.slice(0, previewLength - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space >= previewLength / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * A report's one-line preview in plain text: its first paragraph of prose with the Markdown removed, cut at a sentence
 * when it is long. Tables, code blocks, rules and headings are skipped; a report of only headings previews its first one.
 */
export function reportPreview(report) {
  const lines = String(report ?? '').replace(/\r\n?/g, '\n').replace(/^\s*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^\s*\1[^\n]*$|(?![\s\S]))/gm, '\n').split('\n');
  const paragraph = [];
  let heading = '';
  for (const raw of lines) {
    const line = raw.trim();
    const skipped = tableLine.test(line) || /^(?:[-*_]\s*){3,}$/.test(line) || /^(`{3,}|~{3,})/.test(line);
    const title = /^#{1,6}\s+(.*)$/.exec(line);
    if (!line || skipped || title) {
      if (title && !heading) heading = plainInline(title[1]);
      if (paragraph.length) break;
      continue;
    }
    const marker = blockMarker.exec(line)[0];
    paragraph.push(`${paragraph.length && /[-*+\d]/.test(marker) ? '· ' : ''}${plainInline(line.slice(marker.length))}`);
  }
  return shorten((paragraph.length ? paragraph.join(' ') : heading).replace(/\s+/g, ' ').trim());
}

/**
 * Ploeg's detail as every surface should show it: a Run Ploeg still lists as running reads `stopped` (with `listedAs:
 * 'running'`) once its Work Item is not leased, and a Shift's Round is never lower than the Rounds its own Runs report.
 */
export function reconcileDetail(detail) {
  if (!detail?.item) return detail;
  const runs = (detail.runs || []).map(run => run?.state === 'running' && detail.item.state !== 'leased' ? { ...run, state: 'stopped', listedAs: 'running' } : run);
  const roundOf = shift => shift ? { ...shift, round: Math.max(Number(shift.round) || 0, ...runs.filter(run => !shift.id || !run.shiftId || String(run.shiftId) === String(shift.id)).map(run => Number(run.round) || 0)) } : shift;
  return { ...detail, runs, shifts: (detail.shifts || []).map(roundOf), item: { ...detail.item, latestShift: roundOf(detail.item.latestShift) } };
}

/** Whether a Run on Ploeg's detail is really running: only while its Work Item is leased. */
export function ploegRunActive(item, run) {
  return run?.state === 'running' && item?.state === 'leased';
}

