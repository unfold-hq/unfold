import { escape } from '../core/dom.js';
import { dateTime, plural, time as clock } from '../core/format.js';
import { icon } from '../core/icons.js';
import { commonFields, logExtent, logLevels, logLineShown, logSummaryFields, logVolume, parseLogLine, podLabels } from '../core/run-log.js';
import { button } from './button.js';
import { dl } from './facts.js';
import { segmented } from './segmented.js';

const toMs = value => { const at = Date.parse(value ?? ''); return Number.isFinite(at) ? at : null; };

function highlight(text, query, firstOnly = false) {
  const needle = query.trim().toLowerCase();
  if (!needle) return escape(text);
  const lower = text.toLowerCase();
  let out = '';
  let at = 0;
  for (let found = lower.indexOf(needle); found !== -1; found = lower.indexOf(needle, at)) {
    out += `${escape(text.slice(at, found))}<mark>${escape(text.slice(found, found + needle.length))}</mark>`;
    at = found + needle.length;
    if (firstOnly) break;
  }
  return out + escape(text.slice(at));
}

function stamp(at) {
  const moment = toMs(at);
  if (moment === null) return '';
  return `${clock(moment, { seconds: true })}.${String(new Date(moment).getMilliseconds()).padStart(3, '0')}`;
}

function lineKey(line, index, lines) {
  let repeat = 0;
  for (let back = index - 1; back >= 0 && lines[back].at === line.at; back--) repeat++;
  return `${String(line.at).replace(/\D/g, '')}-${repeat}`;
}

function fieldsText(fields, query) {
  return fields.map(([key, value]) => `<span class="log-field"><span class="log-field-key">${highlight(key, query)}=</span>${highlight(/\s/.test(value) || value === '' ? JSON.stringify(value) : value, query)}</span>`).join(' ');
}

function matchInDetail(line, query) {
  const needle = query.trim().toLowerCase();
  if (!needle) return '';
  const source = line.text.toLowerCase().includes(needle) ? line.text : line.stream || '';
  const index = source.toLowerCase().indexOf(needle);
  if (index < 0) return '';
  const start = Math.max(0, index - 18), end = index + needle.length + 18;
  return `<span class="log-match">${start ? '…' : ''}${highlight(source.slice(start, end), query)}${end < source.length ? '…' : ''}</span>`;
}

function lineMarkup(run, line, parsed, { index, lines, view, hidden, several, pods, continued }) {
  const level = logLevels.find(entry => entry.id === parsed.level);
  const fields = logSummaryFields(parsed.fields, hidden);
  const time = view.times ? `<time class="log-time num" datetime="${escape(line.at)}" title="${escape(dateTime(line.at))}">${escape(stamp(line.at))}</time>` : '';
  const badge = `<span class="log-level"${level ? '' : ' data-empty'}>${level ? escape(level.short) : ''}</span>`;
  const stream = several && line.stream && !continued ? `<span class="log-stream" title="${escape(line.stream)}">${highlight(pods.get(line.stream) || line.stream, view.query)}</span> ` : '';
  const message = parsed.message || (fields.length ? '' : line.text);
  const summary = `${stream}<span class="log-message">${highlight(message, view.query)}</span>${fields.length ? ` ${fieldsText(fields, view.query)}` : ''}`;
  const hit = summary.includes('<mark>') ? '' : matchInDetail(line, view.query);
  const body = `<span class="log-text">${summary}</span>`;
  const facts = [['Time', `<span class="mono">${escape(line.at)}</span>`], ['Level', level ? escape(level.short) : '<span class="subtle">None</span>'], ...(line.stream ? [['Pod', `<span class="mono">${highlight(line.stream, view.query)}</span>`]] : []), ...parsed.fields.map(([key, value]) => [key, `<span class="mono">${highlight(value, view.query, true)}</span>`])];
  const detail = `<div class="log-detail">${dl(facts, { rows: true })}<pre class="log-raw" data-private>${highlight(line.text, view.query, true)}</pre></div>`;
  return `<details class="log-line" id="work-run-log-line-${escape(run.id)}-${lineKey(line, index, lines)}" data-level="${escape(parsed.level || 'none')}"${continued ? ' data-continued' : ''}><summary>${icon('chevron', 'log-arrow')}${time}${badge}${body}${hit}</summary>${detail}</details>`;
}

function continues(previous, line, parsed) {
  return previous.line.at === line.at && previous.line.stream === line.stream && !parsed.level && !parsed.fields.length;
}

const pct = share => `${share.toFixed(3)}%`;
const minBarShare = 6;

function volumeMarkup(run, slices, view) {
  const peak = Math.max(1, ...slices.map(slice => slice.total));
  const width = 100 / slices.length;
  const order = ['debug', 'other', 'info', 'warn', 'error'];
  const bars = slices.map((slice, index) => {
    let base = 100;
    const rects = order.filter(level => slice.counts[level]).map(level => {
      const height = Math.max(minBarShare, (slice.counts[level] / peak) * 100);
      base -= height;
      return `<rect class="log-bar" data-level="${level}" x="0" y="${pct(base)}" width="100%" height="${pct(height)}"/>`;
    }).join('');
    const selected = view.range && view.range.from === slice.from;
    const spoken = `${stamp(new Date(slice.from).toISOString())} to ${stamp(new Date(slice.to).toISOString())}: ${plural(slice.total, 'line')}${slice.counts.error ? `, ${slice.counts.error} ${slice.counts.error === 1 ? 'error' : 'errors'}` : ''}${slice.counts.warn ? `, ${slice.counts.warn} ${slice.counts.warn === 1 ? 'warning' : 'warnings'}` : ''}`;
    const press = slice.total ? `<button type="button" class="log-bin" data-action="work-run-log-range" data-id="${escape(run.id)}" data-from="${slice.from}" data-to="${slice.to}"${index === slices.length - 1 ? ' data-last="true"' : ''} aria-pressed="${selected ? 'true' : 'false'}" title="${escape(spoken)}"><span class="sr-only">${escape(spoken)}</span></button>` : '';
    return `<g>${rects ? `<svg x="${pct(index * width)}" y="0" width="${pct(width)}" height="100%" preserveAspectRatio="none" overflow="visible" aria-hidden="true">${rects}</svg>` : ''}${press ? `<foreignObject x="${pct(index * width)}" y="0" width="${pct(width)}" height="100%">${press}</foreignObject>` : ''}</g>`;
  }).join('');
  const first = slices[0];
  const last = slices.at(-1);
  const axis = `<div class="log-axis meta num" aria-hidden="true"><span>${escape(clock(first.from, { seconds: true }))}</span><span>${escape(clock(last.to, { seconds: true }))}</span></div>`;
  return `<div class="log-volume"><svg class="log-volume-chart" width="100%" height="100%" role="group" aria-label="Log lines over time">${bars}</svg>${axis}</div>`;
}

/**
 * The log viewer of one Run's pod lines: a volume chart by level over the Run's time (a bar picks a time range), level
 * filters with counts, a search, wrap and time switches, a download of the shown lines, and one row per line that
 * opens to its fields and raw text. Several pods show by a short name; a line that continues the line before it (same
 * pod, same moment, no level or fields) hides its repeated time and pod. Fields every line with fields carries show once above the lines.
 * @param {{ id: string|number, startedAt?: string|null, finishedAt?: string|null }} run
 * @param {{ text: string, at: string, stream?: string }[]} lines
 * @param {{ level: string, query: string, wrap: boolean, times: boolean, range: { from: number, to: number, last?: boolean }|null }} view
 * @param {{ several?: boolean, truncated?: boolean, pods?: Map<string, string> }} [options] `truncated` when only the newest
 *   lines arrived: the chart then spans the lines, not the whole Run. `pods` names each pod, from `podLabels` by default.
 * @returns {string}
 */
export function logViewer(run, lines, view, { several = false, truncated = false, pods: names = null } = {}) {
  const parsed = lines.map(line => parseLogLine(line.text));
  const hidden = commonFields(parsed);
  const counts = Object.fromEntries(logLevels.map(level => [level.id, parsed.filter(line => line.level === level.id).length]));
  const present = logLevels.filter(level => counts[level.id] || view.level === level.id);
  const shown = lines.map((line, index) => ({ line, parsed: parsed[index], index })).filter(({ line, parsed: form }) => logLineShown(line, form, view));
  const extent = logExtent(lines, run, { truncated });
  const pods = names ?? podLabels([...new Set(lines.map(line => line.stream).filter(Boolean))]);
  const volume = extent ? volumeMarkup(run, logVolume(lines, parsed, extent), view) : '';
  const levels = present.length ? segmented({ label: 'Level', action: 'work-run-log-level', items: [{ id: 'all', label: 'All', count: lines.length, selected: view.level === 'all' }, ...present.map(level => ({ id: level.id, label: level.label, count: counts[level.id], selected: view.level === level.id }))] }) : '';
  const search = `<label class="log-search"><span class="sr-only">Search these lines</span>${icon('search')}<input type="search" id="work-run-log-search-${escape(run.id)}" data-run-log-search data-id="${escape(run.id)}" value="${escape(view.query)}" placeholder="Search lines" autocomplete="off" spellcheck="false"></label>`;
  const display = segmented({ label: 'Line display', action: 'work-run-log-toggle', items: [{ id: 'wrap', label: 'Wrap', selected: view.wrap }, { id: 'times', label: 'Times', selected: view.times }] });
  const download = button({ label: 'Download', icon: 'download', variant: 'ghost', size: 'xs', action: 'work-run-log-download', data: { id: run.id }, title: 'Download the shown lines as a text file' });
  const range = view.range ? `<p class="meta log-range">Only ${escape(stamp(new Date(view.range.from).toISOString()))} to ${escape(stamp(new Date(view.range.to).toISOString()))} ${button({ label: 'Show all times', icon: 'x', variant: 'ghost', size: 'xs', action: 'work-run-log-range', data: { id: run.id } })}</p>` : '';
  const common = hidden.length ? `<details class="meta log-common" id="work-run-log-common-${escape(run.id)}" data-private><summary>Shared fields</summary>${fieldsText(hidden, view.query)}</details>` : '';
  const filtered = shown.length !== lines.length;
  const tally = `<p class="meta log-tally" role="status"><span class="num">${escape(filtered ? `${shown.length} of ${plural(lines.length, 'line')}` : plural(lines.length, 'line'))}</span>${filtered ? ' shown' : ''}</p>`;
  const rows = shown.length
    ? shown.map(({ line, parsed: form, index }, at) => lineMarkup(run, line, form, { index, lines, view, hidden, several, pods, continued: at > 0 && continues(shown[at - 1], line, form) })).join('')
    : `<p class="log-none meta">No line matches. ${button({ label: 'Clear filters', variant: 'ghost', size: 'xs', action: 'work-run-log-clear', data: { id: run.id } })}</p>`;
  return `${volume}<div class="log-tools">${levels}${search}${display}${download}</div>${range}${common}${tally}<div class="log-lines" data-exact-numbers data-private data-run-log="${escape(run.id)}" data-wrap="${view.wrap ? 'true' : 'false'}" tabindex="0" role="region" aria-label="${escape(`Pod logs of Run ${run.id}`)}">${rows}</div>`;
}
