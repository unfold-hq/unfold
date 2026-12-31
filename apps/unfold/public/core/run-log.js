/** The number of bars in a Run's log volume chart. */
export const logBins = 30;

/** The levels a log line can carry, most severe first, with what the page calls them. */
export const logLevels = Object.freeze([
  Object.freeze({ id: 'error', label: 'Errors', short: 'ERROR' }),
  Object.freeze({ id: 'warn', label: 'Warnings', short: 'WARN' }),
  Object.freeze({ id: 'info', label: 'Info', short: 'INFO' }),
  Object.freeze({ id: 'debug', label: 'Debug', short: 'DEBUG' }),
]);

const levelWords = new Map([
  ...['fatal', 'panic', 'crit', 'critical', 'alert', 'emerg', 'error', 'err', 'e'].map(word => [word, 'error']),
  ...['warn', 'warning', 'w'].map(word => [word, 'warn']),
  ...['info', 'notice', 'information', 'i'].map(word => [word, 'info']),
  ...['debug', 'trace', 'verbose', 'd'].map(word => [word, 'debug']),
]);
const levelKeys = ['level', 'lvl', 'severity', 'levelname', 'log.level'];
const messageKeys = ['msg', 'message'];
const timeKeys = ['time', 'ts', 'timestamp', '@timestamp', 't'];
const plainLevel = /^.{0,64}?\b(FATAL|PANIC|CRITICAL|ERROR|ERR|WARN|WARNING|INFO|DEBUG|TRACE)\b/;
const logfmtPair = /([^\s="]+)=("(?:[^"\\]|\\.)*(?:"|$)|[^\s]*)/y;

/** The page's level for a level word such as `WARNING` or `err`; null for anything else. */
export function levelOf(word) {
  return typeof word === 'string' ? levelWords.get(word.trim().toLowerCase()) ?? null : null;
}

function unquote(value) {
  if (!value.startsWith('"')) return value;
  const closed = value.length > 1 && value.endsWith('"') && !value.endsWith('\\"');
  try { return JSON.parse(closed ? value : `${value}"`); } catch { return closed ? value.slice(1, -1) : value.slice(1); }
}

/** The `key=value` pairs of a logfmt line, or null when the line is not logfmt from its start. */
export function logfmtPairs(text) {
  const pairs = [];
  let at = 0;
  while (at < text.length) {
    while (text[at] === ' ' || text[at] === '\t') at++;
    if (at >= text.length) break;
    logfmtPair.lastIndex = at;
    const match = logfmtPair.exec(text);
    if (!match) return null;
    pairs.push([match[1], unquote(match[2])]);
    at = logfmtPair.lastIndex;
  }
  return pairs.length >= 2 ? pairs : null;
}

function fieldText(value) {
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function structured(pairs) {
  const keys = new Set(pairs.map(([key]) => key.toLowerCase()));
  if (!levelKeys.some(key => keys.has(key)) && !messageKeys.some(key => keys.has(key))) return null;
  let level = null;
  let message = '';
  const fields = [];
  for (const [key, value] of pairs) {
    const name = key.toLowerCase();
    if (levelKeys.includes(name) && level === null) { level = levelOf(fieldText(value)); if (level) continue; }
    if (messageKeys.includes(name) && !message) { message = fieldText(value); continue; }
    if (timeKeys.includes(name)) continue;
    fields.push([key, fieldText(value)]);
  }
  return { level, message, fields };
}

/**
 * What one pod log line says: its level (`error`, `warn`, `info`, `debug` or null), its message and its other fields.
 * Reads logfmt (Go `slog` text) and JSON lines; any other line is its own message, with a level only when a level
 * word leads it. The line's own time field is dropped because the log store's time is shown.
 * @param {string} text
 * @returns {{ level: string|null, message: string, fields: [string, string][] }}
 */
export function parseLogLine(text) {
  const line = typeof text === 'string' ? text : '';
  if (line.startsWith('{')) {
    try {
      const value = JSON.parse(line);
      if (value && typeof value === 'object' && !Array.isArray(value)) { const found = structured(Object.entries(value)); if (found) return found; }
    } catch {}
  }
  const pairs = logfmtPairs(line);
  const found = pairs ? structured(pairs) : null;
  if (found) return found;
  return { level: levelOf(plainLevel.exec(line)?.[1]), message: line, fields: [] };
}

/** The fields every line of `parsed` that carries fields carries with the same value, when at least two lines carry fields. */
export function commonFields(parsed) {
  const withFields = parsed.filter(line => line.fields.length);
  if (withFields.length < 2) return [];
  const [first, ...rest] = withFields;
  return first.fields.filter(([key, value]) => rest.every(line => line.fields.some(([other, text]) => other === key && text === value)));
}

const contextKey = /^(?:trace|traceparent|span|work_?item|external|team|role|shift|round|run|pod|request|correlation|session)(?:_?id)?$|(?:^|[._-])(?:id|bytes|argv|links)$/i;
const resultKey = /^(?:outcome|failure_reason|reason|err(?:or)?|status|(?:exit_?)?code)$/i;

/** Up to two short, distinctive facts beside the message. Keep the full set in the open line. */
export function logSummaryFields(fields, common) {
  const facts = fields.filter(([key, value]) => {
    if (contextKey.test(key) || !value.trim() || key.length + value.length > 64 || /^\s*[[{]|[\r\n]/.test(value)) return false;
    if (resultKey.test(key)) return true;
    return value !== '0' && !common.some(([name, same]) => name === key && same === value);
  });
  return facts.sort(([a], [b]) => Number(resultKey.test(b)) - Number(resultKey.test(a))).slice(0, 2);
}

/** The view settings of a Run's log panel before anyone changes them. */
export function defaultLogView() {
  return { level: 'all', query: '', wrap: true, times: true, range: null };
}

const toMs = value => { const at = Date.parse(value ?? ''); return Number.isFinite(at) ? at : null; };

/** Whether `line` (with its `parsed` form) passes the panel's level, search and time range settings. */
export function logLineShown(line, parsed, view) {
  if (view.level !== 'all' && parsed.level !== view.level) return false;
  const query = view.query.trim().toLowerCase();
  if (query && !line.text.toLowerCase().includes(query) && !(line.stream || '').toLowerCase().includes(query)) return false;
  if (view.range) { const at = toMs(line.at); if (at === null || at < view.range.from || at > view.range.to || (at === view.range.to && !view.range.last)) return false; }
  return true;
}

/**
 * The time window a Run's volume chart covers: the Run's start to its end (or the last line while it runs), widened
 * to include every line; at least a second wide; null without any time.
 */
export function logExtent(lines, run = {}, { truncated = false } = {}) {
  const runMoments = truncated && lines.length ? [] : [toMs(run.startedAt), toMs(run.finishedAt)];
  const moments = [...runMoments, ...lines.map(line => toMs(line.at))].filter(at => at !== null);
  if (!moments.length) return null;
  const from = Math.min(...moments);
  return { from, to: Math.max(...moments, from + 1000) };
}

/**
 * Counts `lines` per level in `bins` equal slices of `extent`; lines without a level count as `other`.
 * @returns {{ from: number, to: number, counts: Record<string, number>, total: number }[]}
 */
export function logVolume(lines, parsed, extent, bins = logBins) {
  const width = (extent.to - extent.from) / bins;
  const slices = Array.from({ length: bins }, (_, index) => ({ from: extent.from + index * width, to: index === bins - 1 ? extent.to : extent.from + (index + 1) * width, counts: { error: 0, warn: 0, info: 0, debug: 0, other: 0 }, total: 0 }));
  lines.forEach((line, index) => {
    const at = toMs(line.at);
    if (at === null || at < extent.from || at > extent.to) return;
    const slice = slices[Math.min(bins - 1, Math.floor((at - extent.from) / width))];
    slice.counts[parsed[index].level || 'other'] += 1;
    slice.total += 1;
  });
  return slices;
}

/**
 * A short name per pod for the pod column: `sandbox` for a Ploeg sandbox pod (`sbx-` before its worker's name),
 * `worker` for a Ploeg worker pod, otherwise the name part no other pod shares, or the whole name.
 * @param {string[]} pods
 * @returns {Map<string, string>}
 */
export function podLabels(pods) {
  const labels = new Map();
  const segments = pods.map(pod => pod.split('-'));
  pods.forEach((pod, index) => {
    if (/^sbx-/.test(pod)) { labels.set(pod, 'sandbox'); return; }
    if (/(?:^|-)worker-/.test(pod)) { labels.set(pod, 'worker'); return; }
    const own = segments[index].find(part => part && segments.every((other, at) => at === index || !other.includes(part)));
    labels.set(pod, own || pod);
  });
  const taken = new Map();
  for (const [pod, label] of labels) { const count = (taken.get(label) || 0) + 1; taken.set(label, count); if (count > 1) labels.set(pod, `${label} ${count}`); }
  return labels;
}

/** The shown lines of a Run as text for a file: time, pod when several, then the line. */
export function logDownloadText(lines, view, { several = false } = {}) {
  return lines.filter(line => logLineShown(line, parseLogLine(line.text), view)).map(line => `${line.at} ${several && line.stream ? `${line.stream} ` : ''}${line.text}`).join('\n') + '\n';
}
