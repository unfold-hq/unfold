import { escape, safeUrl } from '../core/dom.js';
import { dateTime, duration } from '../core/format.js';
import { attr, dataAttrs } from './markup.js';

const labelledShare = 9;
const minimumWidth = 0.4;
const pct = share => `${share.toFixed(3)}%`;
const clamp = share => Math.min(100, Math.max(0, share));
const toMs = value => { const at = Date.parse(value ?? ''); return Number.isFinite(at) ? at : null; };
const placeIn = (span, at) => ((at - span.from) / (span.to - span.from)) * 100;

function barMarkup(bar, { span, now }) {
  const start = toMs(bar.start);
  const running = bar.end === null;
  const end = running ? now : toMs(bar.end);
  if (start === null || end === null || end < span.from || start > span.to) return '';
  const from = clamp(placeIn(span, start));
  const width = Math.max(minimumWidth, clamp(placeIn(span, end)) - from);
  const spoken = `${bar.label}${bar.detail && bar.detail !== bar.label ? ` (${bar.detail})` : ''}: ${dateTime(bar.start)} to ${running ? 'now' : dateTime(bar.end)}, ${duration((end - start) / 1000) || '0 s'}`;
  const attributes = `class="lane-bar" data-tone="${escape(bar.tone)}"${bar.waiting ? ' data-waiting' : ''}${running ? ' data-running' : ''} title="${escape(spoken)}"`;
  const inner = `${width >= labelledShare ? `<span class="lane-bar-label" aria-hidden="true">${escape(bar.label)}</span>` : ''}<span class="sr-only">${escape(spoken)}</span>`;
  const href = bar.href && /^#[A-Za-z0-9/_%-]+$/.test(bar.href) ? bar.href : '';
  const element = bar.action ? `<button type="button" ${attributes}${attr('data-action', bar.action)}${dataAttrs(bar.data)}>${inner}</button>` : href ? `<a ${attributes} href="${escape(href)}">${inner}</a>` : `<span ${attributes}>${inner}</span>`;
  return `<foreignObject x="${pct(Math.min(from, 100 - minimumWidth))}" y="0" width="${pct(width)}" height="100%">${element}</foreignObject>`;
}

function markMarkup(mark, { span }) {
  const at = toMs(mark.at);
  if (at === null || at < span.from || at > span.to) return '';
  const spoken = `${mark.label}: ${dateTime(mark.at)}`;
  return `<svg x="${pct(placeIn(span, at))}" y="50%" width="1" height="1" overflow="visible" class="lane-mark" data-tone="${escape(mark.tone)}" role="img" aria-label="${escape(spoken)}"><title>${escape(spoken)}</title><rect x="-5" y="-5" width="10" height="10" transform="rotate(45)"/></svg>`;
}

function laneMarkup(lane, context) {
  const url = safeUrl(lane.url);
  const name = url ? `<a class="lane-name" href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(lane.label)}</a>` : `<span class="lane-name">${escape(lane.label)}</span>`;
  const items = [...lane.bars.map(bar => barMarkup(bar, context)), ...(lane.marks ?? []).map(mark => markMarkup(mark, context))].join('');
  return `<li class="lane" data-group="${escape(lane.group)}"><div class="lane-label">${name}<span class="lane-sub">${escape(lane.sublabel)}</span></div><svg class="lane-track" width="100%" height="100%" role="group" aria-label="${escape(lane.label)}">${items}</svg></li>`;
}

/**
 * Who worked when: one lane per row on a shared time axis, with a line for now while anything still runs. Every bar and
 * mark carries its times as text for a screen reader and as a tooltip. A bar with an `action` is a button, one with an
 * in-page `href` a link.
 * @param {object} options
 * @param {{ key: string, group: string, label: string, sublabel: string, url?: string|null, bars: object[], marks?: object[] }[]} options.lanes
 *   A bar is `{ start, end, label, detail, tone, waiting?, href?, action?, data? }`; an `end` of null still runs. A mark is `{ at, label, tone }`.
 * @param {{ from: number, to: number }} options.span The window in milliseconds.
 * @param {{ share: number, label: string }[]} options.ticks Axis labels, each at a share from 0 to 100.
 * @param {number} options.now
 * @param {string} options.label Accessible name.
 * @returns {string}
 */
export function laneChart({ lanes, span, ticks, now, label }) {
  const live = lanes.some(lane => lane.bars.some(bar => bar.end === null)) && now >= span.from && now <= span.to;
  const at = pct(placeIn(span, now));
  const axis = `<svg class="lane-axis" width="100%" height="100%" overflow="visible" aria-hidden="true">${ticks.map((tick, index) => `<text x="${pct(tick.share)}" y="70%" text-anchor="${index === 0 && tick.share < 5 ? 'start' : 'middle'}">${escape(tick.label)}</text>`).join('')}</svg>`;
  const grid = `<svg class="lane-grid" width="100%" height="100%" overflow="visible" aria-hidden="true">${ticks.map(tick => `<line x1="${pct(tick.share)}" x2="${pct(tick.share)}" y1="0" y2="100%"/>`).join('')}${live ? `<line class="lane-now" x1="${at}" x2="${at}" y1="0" y2="100%"/><text class="lane-now-label" x="${at}" y="-4" text-anchor="middle">Now</text>` : ''}</svg>`;
  return `<div class="lane-chart" role="group" aria-label="${escape(label)}">${axis}<div class="lane-body">${grid}<ol class="lanes">${lanes.map(lane => laneMarkup(lane, { span, now })).join('')}</ol></div></div>`;
}
