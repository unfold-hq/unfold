import { escape, safeUrl } from './dom.js';
import { icon } from './icons.js';
import * as format from './format.js';
import { stateMeta } from './states.js';

const toneNames = new Set(['neutral', 'live', 'attention', 'review', 'success', 'danger', 'severe', 'accent']);
const variants = new Set(['primary', 'secondary', 'ghost', 'danger', 'danger-ghost']);
const sizes = new Set(['xs', 'sm', 'md', 'lg']);
const avatarTones = ['neutral', 'accent', 'review', 'live', 'success', 'severe'];
const calloutIcons = { neutral: 'info', accent: 'info', live: 'activity', attention: 'alert', review: 'eye', success: 'check-circle', danger: 'x-circle', severe: 'alert' };

const html = value => Array.isArray(value) ? value.join('') : value === undefined || value === null || value === false ? '' : String(value);
const present = value => value !== undefined && value !== null && value !== false && value !== '';
const toneOf = value => toneNames.has(value) ? value : 'neutral';
const toneAttr = value => toneNames.has(value) ? ` data-tone="${value}"` : '';
const attr = (name, value) => value === undefined || value === null || value === false ? '' : value === true ? ` ${name}` : ` ${name}="${escape(value)}"`;
const idAttr = value => present(value) ? ` id="${escape(value)}"` : '';
const amount = value => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : null;
const round2 = value => Math.round(value * 100) / 100;
const moneyText = value => format.money(value);

function dataAttrs(data) {
  if (!data || typeof data !== 'object') return '';
  return Object.entries(data).map(([key, value]) => {
    const name = String(key).replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`).replace(/[^a-z0-9-]/g, '');
    return name ? attr(`data-${name}`, value) : '';
  }).join('');
}

function actionAttrs(action, data) {
  return `${present(action) ? ` data-action="${escape(action)}"` : ''}${dataAttrs(data)}`;
}

const inAppOrigin = 'http://in-app.invalid';

function inAppPath(text) {
  if (!/^(#|\?|\/(?![/\\]))/.test(text) || /[\u0000-\u001f\u007f\\]/.test(text)) return false;
  try { return new URL(text, `${inAppOrigin}/`).origin === inAppOrigin; } catch { return false; }
}

function linkTarget(href, external) {
  if (!present(href)) return null;
  const text = String(href);
  if (!external && inAppPath(text)) return text;
  return safeUrl(text);
}

function externalAttrs(external) {
  return external ? ' target="_blank" rel="noopener noreferrer"' : '';
}

const newTab = '<span class="sr-only"> (opens in a new tab)</span>';

function timeElement(iso, display) {
  if (!present(iso)) return '';
  return format.timeHtml(iso, { display }) || `<span class="subtle">${escape(iso)}</span>`;
}

/**
 * A button, or a link styled as one when `href` is set. Text params (`label`, `ariaLabel`, `title`) are escaped;
 * `href` must be an in-app path (`#…`, `?…` or `/…` that resolves to this origin, with no backslash or control character) or pass `safeUrl()`; otherwise the control renders disabled.
 * @param {object} options
 * @param {string} [options.label] Visible text.
 * @param {string} [options.icon] Leading glyph name from core/icons.js.
 * @param {'primary'|'secondary'|'ghost'|'danger'|'danger-ghost'} [options.variant] Defaults to `secondary`.
 * @param {'xs'|'sm'|'md'|'lg'} [options.size] Defaults to `md`.
 * @param {string} [options.action] Value of `data-action`.
 * @param {Record<string, string|number|boolean>} [options.data] Extra `data-*` attributes; camelCase keys become kebab-case.
 * @param {string} [options.href] Renders an `<a>`.
 * @param {boolean} [options.external] Opens `href` in a new tab with `rel="noopener noreferrer"`.
 * @param {boolean} [options.disabled]
 * @param {boolean} [options.busy] Shows a spinner, sets `aria-busy` and disables the button.
 * @param {string|string[]} [options.kbd] Keyboard hint shown after the label, hidden from the accessible name.
 * @param {'button'|'submit'|'reset'} [options.type] Defaults to `button`.
 * @param {string} [options.id]
 * @param {string} [options.ariaLabel]
 * @param {string} [options.title]
 * @param {string} [options.value] The `value` of a submit button, for example inside `<form method="dialog">`.
 * @param {boolean} [options.autofocus] Takes the focus when its dialog opens.
 * @returns {string}
 */
export function button({ label = '', icon: glyph, variant = 'secondary', size = 'md', action, data = {}, href, external = false, disabled = false, busy = false, kbd: keys, type = 'button', id, ariaLabel, title, value, autofocus = false } = {}) {
  const labelled = present(label);
  const classes = ['button', variants.has(variant) ? variant : 'secondary', sizes.has(size) && size !== 'md' ? size : '', !labelled && glyph ? 'icon-only' : ''].filter(Boolean).join(' ');
  const lead = busy ? '<span class="spinner" aria-hidden="true"></span>' : glyph ? icon(glyph) : '';
  const hint = present(keys) ? kbd(keys).replace('<span class="kbd-group"', '<span class="kbd-group" aria-hidden="true"') : '';
  const opensTab = present(href) && external && !labelled && present(ariaLabel);
  const common = `${idAttr(id)}${attr('aria-label', opensTab ? `${ariaLabel} (opens in a new tab)` : ariaLabel)}${attr('title', title)}${actionAttrs(action, data)}`;
  if (present(href)) {
    const target = linkTarget(href, external);
    const inner = `${lead}${labelled ? `<span class="button-label">${escape(label)}</span>` : ''}${hint}${external && target && labelled ? `${icon('external', 'button-external')}${newTab}` : ''}`;
    if (!target || disabled) return `<a class="${classes}" role="link" aria-disabled="true"${common}>${inner}</a>`;
    return `<a class="${classes}" href="${escape(target)}"${externalAttrs(external)}${common}>${inner}</a>`;
  }
  const inner = `${lead}${labelled ? `<span class="button-label">${escape(label)}</span>` : ''}${hint}`;
  const safeType = ['button', 'submit', 'reset'].includes(type) ? type : 'button';
  return `<button type="${safeType}" class="${classes}"${common}${attr('value', value)}${autofocus ? ' autofocus' : ''}${disabled || busy ? ' disabled' : ''}${busy ? ' aria-busy="true"' : ''}>${inner}</button>`;
}

/**
 * A square button that shows only a glyph; `label` becomes its accessible name and tooltip. With `external`, the
 * accessible name also says that the link opens in a new tab.
 * @param {object} options
 * @param {string} options.icon Glyph name.
 * @param {string} options.label Accessible name (escaped).
 * @param {string} [options.action]
 * @param {Record<string, string|number|boolean>} [options.data]
 * @param {string} [options.href]
 * @param {boolean} [options.external]
 * @param {'primary'|'secondary'|'ghost'|'danger'|'danger-ghost'} [options.variant] Defaults to `ghost`.
 * @param {'xs'|'sm'|'md'|'lg'} [options.size]
 * @param {boolean} [options.disabled]
 * @param {string} [options.id]
 * @returns {string}
 */
export function iconButton({ icon: glyph, label, action, data, href, external, variant = 'ghost', size = 'md', disabled = false, id } = {}) {
  return button({ icon: glyph || 'circle', variant, size, action, data, href, external, disabled, id, ariaLabel: label, title: label });
}

/**
 * A status lozenge: glyph plus label on a tone tint. Text params are escaped.
 * @param {object} options
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'|'accent'} [options.tone]
 * @param {string} [options.glyph] Glyph name; omit for a text-only badge.
 * @param {string} options.label
 * @param {string} [options.lead] Words a screen reader hears before the label, not shown, such as "Health: ".
 * @param {string} [options.title] Tooltip.
 * @param {'sm'|'md'} [options.size]
 * @param {'solid'|'outline'|'plain'} [options.style]
 * @returns {string}
 */
export function badge({ tone, glyph, label = '', lead = '', title, size, style } = {}) {
  const classes = ['badge', size === 'sm' ? 'sm' : '', ['solid', 'outline', 'plain'].includes(style) ? style : ''].filter(Boolean).join(' ');
  return `<span class="${classes}" data-tone="${toneOf(tone)}"${attr('title', title)}>${glyph ? icon(glyph) : ''}${lead ? `<span class="sr-only">${escape(lead)}</span>` : ''}${escape(label)}</span>`;
}

/**
 * The badge of a state from the shared vocabulary in core/states.js, with an optional reason after it (for example
 * the reason a Work Item needs you). `stateKey` is a key that `stateMeta` reads (`'needs_human'`, or with a kind
 * prefix such as `'session:queued'` or `'run:running'`) or a state meta object `{ key, label, tone, glyph, live }`.
 * Running states show the live dot instead of a glyph.
 * @param {string|{key: string, label: string, tone: string, glyph?: string, live?: boolean}} stateKey
 * @param {object} [options]
 * @param {string} [options.reason] Plain text (escaped).
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'} [options.reasonTone] Defaults to the state's tone.
 * @returns {string}
 */
export function stateBadge(stateKey, { reason, reasonTone } = {}) {
  const meta = stateKey && typeof stateKey === 'object' ? stateKey : stateMeta(stateKey);
  const tone = toneOf(meta.tone);
  const lead = meta.live ? '<span class="live-dot" aria-hidden="true"></span>' : icon(meta.glyph || 'circle');
  const pill = `<span class="badge" data-tone="${tone}" data-state="${escape(meta.key)}">${lead}${escape(meta.label)}</span>`;
  if (!present(reason)) return pill;
  return `<span class="state-badge">${pill}<span class="state-reason" data-tone="${toneOf(reasonTone || tone)}">${escape(reason)}</span></span>`;
}

/**
 * A small tag for metadata (team, repository, reason). A link with `href`, a button with `action`, otherwise a span.
 * @param {object} options
 * @param {string} options.label Escaped.
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'|'accent'} [options.tone] Omit for the plain outline chip.
 * @param {string} [options.icon] Glyph name.
 * @param {string} [options.title]
 * @param {string} [options.href]
 * @param {boolean} [options.external]
 * @param {string} [options.action]
 * @param {Record<string, string|number|boolean>} [options.data]
 * @returns {string}
 */
export function chip({ label = '', tone, icon: glyph, title, href, external = false, action, data } = {}) {
  const inner = `${glyph ? icon(glyph) : ''}<span>${escape(label)}</span>`;
  const common = `${toneAttr(tone)}${attr('title', title)}`;
  const target = linkTarget(href, external);
  if (target) return `<a class="chip" href="${escape(target)}"${externalAttrs(external)}${common}${actionAttrs(action, data)}>${inner}${external ? newTab : ''}</a>`;
  if (present(action)) return `<button type="button" class="chip"${common}${actionAttrs(action, data)}>${inner}</button>`;
  return `<span class="chip"${common}${dataAttrs(data)}>${inner}</span>`;
}

/**
 * The error code a failure came with, as a line a person can quote when they ask for help; the code is listed on the
 * error codes page. Empty without a code.
 * @param {string} [code]
 * @returns {string}
 */
export function errorCodeNote(code) {
  const value = String(code ?? '').trim();
  return /^[a-z][a-z0-9_]{0,63}$/.test(value) ? `<p class="error-code">Error code <code>${escape(value)}</code></p>` : '';
}

/**
 * A round count badge. Returns an empty string when `n` is null or undefined (unknown is not zero).
 * @param {number|string|null|undefined} n
 * @param {object} [options]
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'|'accent'} [options.tone] Filled emphasis when set.
 * @param {string} [options.label] Accessible text that replaces the bare number, for example "3 waiting".
 * @returns {string}
 */
export function count(n, { tone, label } = {}) {
  if (n === null || n === undefined || n === '') return '';
  return `<span class="count"${toneAttr(tone)}${present(label) ? ` aria-label="${escape(label)}"` : ''}>${escape(n)}</span>`;
}

/**
 * A bordered surface with an optional header. `title` and `subtitle` are text; `actions` and `body` are HTML.
 * @param {object} options
 * @param {string} [options.id] Element id; the title gets `<id>-title`.
 * @param {string} [options.title]
 * @param {string} [options.subtitle]
 * @param {string|string[]} [options.actions] HTML.
 * @param {string|string[]} [options.body] HTML.
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'|'accent'} [options.tone] Tints the header.
 * @param {boolean} [options.flush] Removes the body padding, for lists and tables.
 * @param {string} [options.icon] Glyph before the title.
 * @param {2|3|4} [options.level] Heading level of the title; defaults to 2.
 * @param {boolean} [options.region] Names the card by its title so it becomes a region landmark; keep it for the one
 *   or two cards a person jumps to, so landmark navigation stays short.
 * @returns {string}
 */
export function card({ id, title, subtitle, actions, body, tone, flush = false, icon: glyph, level = 2, region = false } = {}) {
  const heading = [2, 3, 4].includes(level) ? level : 2;
  const titleId = present(id) && present(title) ? `${id}-title` : '';
  const labelled = region && titleId;
  const header = present(title) || present(html(actions)) ? `<header class="card-header"><div class="card-heading">${present(title) ? `<h${heading} class="card-title"${idAttr(titleId)}>${glyph ? icon(glyph) : ''}${escape(title)}</h${heading}>` : ''}${present(subtitle) ? `<p class="card-subtitle">${escape(subtitle)}</p>` : ''}</div>${present(html(actions)) ? `<div class="card-actions">${html(actions)}</div>` : ''}</header>` : '';
  const tag = present(title) ? 'section' : 'div';
  return `<${tag} class="card${flush ? ' flush' : ''}"${idAttr(id)}${labelled ? ` aria-labelledby="${escape(titleId)}"` : ''}${toneAttr(tone)}>${header}<div class="card-body">${html(body)}</div></${tag}>`;
}

/**
 * A titled page section. `title` and `description` are text; `actions` and `body` are HTML.
 * @param {object} options
 * @param {string} [options.id] Element id; the title gets `<id>-title` and labels the section.
 * @param {string} options.title
 * @param {number|null} [options.count] Shown as a count badge after the title; null or undefined hides it.
 * @param {string} [options.description]
 * @param {string|string[]} [options.actions] HTML.
 * @param {string|string[]} [options.body] HTML.
 * @param {2|3|4} [options.level] Heading level; defaults to 2.
 * @returns {string}
 */
export function section({ id, title = '', count: total, description, actions, body, level = 2 } = {}) {
  const heading = [2, 3, 4].includes(level) ? level : 2;
  const titleId = present(id) ? `${id}-title` : '';
  return `<section class="section"${idAttr(id)}${titleId ? ` aria-labelledby="${escape(titleId)}"` : ''}><header class="section-header"><div class="section-heading"><h${heading} class="section-title"${idAttr(titleId)}>${escape(title)}${count(total)}</h${heading}>${present(description) ? `<p class="section-description">${escape(description)}</p>` : ''}</div>${present(html(actions)) ? `<div class="section-actions">${html(actions)}</div>` : ''}</header><div class="section-body">${html(body)}</div></section>`;
}

/**
 * The page heading block with the page's single `<h1>` (focusable with `tabindex="-1"` for route changes).
 * `overline`, `title` and `subtitle` are text; `actions` and `meta` are HTML.
 * @param {object} options
 * @param {string} [options.overline]
 * @param {string} options.title
 * @param {string} [options.subtitle]
 * @param {string|string[]} [options.actions] HTML.
 * @param {string|string[]} [options.meta] HTML, for example badges and times.
 * @returns {string}
 */
export function pageHeader({ overline, title = '', subtitle, actions, meta } = {}) {
  return `<header class="page-header"><div class="page-header-text">${present(overline) ? `<p class="overline">${escape(overline)}</p>` : ''}<h1 class="page-title" tabindex="-1">${escape(title)}</h1>${present(subtitle) ? `<p class="page-subtitle">${escape(subtitle)}</p>` : ''}${present(html(meta)) ? `<div class="page-meta">${html(meta)}</div>` : ''}</div>${present(html(actions)) ? `<div class="page-actions">${html(actions)}</div>` : ''}</header>`;
}

/**
 * A centred empty state that says what to do next. `title` is text; `body` and `actions` are HTML.
 * @param {object} options
 * @param {string} [options.icon] Glyph name; defaults to `inbox`.
 * @param {string} options.title
 * @param {string|string[]} [options.body] HTML.
 * @param {string|string[]} [options.actions] HTML.
 * @param {boolean} [options.compact]
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'|'accent'} [options.tone] `success` for all-clear, `danger` for errors.
 * @param {{ icon?: (name: string) => string }} [render] Glyph renderer; defaults to core/icons.js.
 * @returns {string}
 */
export function emptyState({ icon: glyph = 'inbox', title = '', body, actions, compact = false, tone } = {}, { icon: draw = icon } = {}) {
  return `<div class="empty-state${compact ? ' compact' : ''}"${toneAttr(tone)}><span class="empty-state-icon" aria-hidden="true">${draw(glyph)}</span><p class="empty-state-title">${escape(title)}</p>${present(html(body)) ? `<div class="empty-state-body">${html(body)}</div>` : ''}${present(html(actions)) ? `<div class="empty-state-actions">${html(actions)}</div>` : ''}</div>`;
}

/**
 * Placeholder blocks while data loads. Hidden from assistive technology except one "Loading…" text; the caller
 * sets `aria-busy="true"` on the region it fills.
 * @param {object} [options]
 * @param {number} [options.rows] 1 to 20; defaults to 3.
 * @param {'list'|'text'|'table'|'cards'} [options.variant] Defaults to `list`.
 * @returns {string}
 */
export function skeleton({ rows = 3, variant = 'list' } = {}) {
  const total = Math.min(20, Math.max(1, Math.floor(Number(rows)) || 1));
  const kind = ['list', 'text', 'table', 'cards'].includes(variant) ? variant : 'list';
  const one = {
    list: '<div class="skeleton-row"><span class="skeleton circle"></span><span class="skeleton-lines"><span class="skeleton title"></span><span class="skeleton text"></span></span><span class="skeleton pill"></span></div>',
    text: '<span class="skeleton text"></span>',
    table: '<div class="skeleton-row"><span class="skeleton text"></span><span class="skeleton text"></span><span class="skeleton text"></span></div>',
    cards: '<span class="skeleton block"></span>',
  }[kind];
  return `<div class="skeleton-wrap"><span class="sr-only">Loading…</span><div class="skeleton-group" data-variant="${kind}" aria-hidden="true">${kind === 'text' ? '<span class="skeleton title"></span>' : ''}${one.repeat(total)}</div></div>`;
}

/**
 * An inline notice inside a view. `title` is text; `body` and `actions` are HTML. Pass `icon: null` for no glyph.
 * @param {object} options
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'|'accent'} [options.tone] Defaults to `neutral`.
 * @param {string|null} [options.icon] Defaults to the tone's glyph.
 * @param {string} [options.title]
 * @param {string|string[]} [options.body] HTML.
 * @param {string|string[]} [options.actions] HTML.
 * @returns {string}
 */
export function callout({ tone = 'neutral', icon: glyph, title, body, actions } = {}) {
  const shade = toneOf(tone);
  const mark = glyph === null ? '' : `<span class="callout-icon" aria-hidden="true">${icon(glyph || calloutIcons[shade])}</span>`;
  return `<div class="callout" data-tone="${shade}">${mark}<div class="callout-content">${present(title) ? `<p class="callout-title">${escape(title)}</p>` : ''}${present(html(body)) ? `<div class="callout-body">${html(body)}</div>` : ''}</div>${present(html(actions)) ? `<div class="callout-actions">${html(actions)}</div>` : ''}</div>`;
}

/**
 * A budget meter: settled spend (solid) and held spend (lighter) against the authorized amount, drawn with SVG
 * attributes only. Unknown settled spend renders a hatched bar that reads "Not reported", never zero. `demo` reads
 * "Demo · no model calls" and draws no spend. Spend over the authorization turns the bar to the danger tone.
 * @param {object} options
 * @param {number|null} [options.settled] US dollars settled; null or undefined is unknown.
 * @param {number|null} [options.reserved] US dollars held for running work.
 * @param {number|null} [options.authorized] US dollars authorized.
 * @param {boolean} [options.demo]
 * @param {string} [options.label] Caption before the amount; defaults to "Spend". Pass '' for none.
 * @param {'sm'|'md'|'lg'} [options.size] `sm` leaves the percentage out of sight (it stays in the accessible
 *   value) and keeps only an over-budget amount at the end.
 * @param {boolean} [options.observed] The amount is observed so far rather than settled, for a running Run.
 * @returns {string}
 */
export function meter({ settled, reserved, authorized, demo = false, label = 'Spend', size, observed = false } = {}) {
  const spent = amount(settled);
  const held = amount(reserved) ?? 0;
  const budget = amount(authorized);
  const classes = `meter${size === 'sm' || size === 'lg' ? ` ${size}` : ''}`;
  const caption = present(label) ? `<span class="meter-caption">${escape(label)}</span> ` : '';
  const bar = rects => `<svg class="meter-bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true" focusable="false"><rect class="meter-track" width="100" height="6"/>${rects}</svg>`;
  const budgetText = budget ? `of ${escape(moneyText(budget))}` : 'no budget reported';
  const small = size === 'sm';
  if (demo) {
    return `<div class="${classes}" data-demo><div class="meter-label"><span class="meter-text">${caption}<span class="meter-value">Demo · no model calls</span></span>${budget ? `<span class="meter-end">${escape(moneyText(budget))} authorized</span>` : ''}</div>${bar('')}</div>`;
  }
  if (spent === null) {
    return `<div class="${classes}" data-unknown><div class="meter-label"><span class="meter-text">${caption}<span class="meter-value">Not reported</span>${budget ? ` <span class="meter-of">${budgetText}</span>` : ''}</span></div>${bar('')}</div>`;
  }
  if (!budget) {
    return `<div class="${classes}" data-unknown="budget"><div class="meter-label"><span class="meter-text">${caption}<strong class="meter-value">${escape(moneyText(spent))}</strong></span><span class="meter-end">${budgetText}</span></div>${bar('')}</div>`;
  }
  const settledWidth = round2(Math.min(100, spent / budget * 100));
  const reservedWidth = round2(Math.max(0, Math.min(100 - settledWidth, held / budget * 100)));
  const over = spent > budget;
  const level = over ? 'over' : (spent + held) / budget >= 0.8 - 1e-9 ? 'warn' : '';
  const reservedText = held > 0 ? `, ${moneyText(held)} held` : '';
  const valueText = `${moneyText(spent)} ${observed ? 'observed so far' : 'settled'} of ${moneyText(budget)} authorized${reservedText}${over ? `, ${moneyText(round2(spent - budget))} over budget` : ''}`;
  const end = over ? `${escape(moneyText(round2(spent - budget)))} over` : small ? '' : `${Math.round(spent / budget * 100)}%`;
  const rects = `${settledWidth > 0 ? `<rect class="meter-settled" width="${settledWidth}" height="6"/>` : ''}${reservedWidth > 0 ? `<rect class="meter-reserved" x="${settledWidth}" width="${reservedWidth}" height="6"/>` : ''}`;
  return `<div class="${classes}"${level ? ` data-level="${level}"` : ''} role="meter" aria-label="${escape(present(label) ? label : 'Spend')}" aria-valuemin="0" aria-valuemax="${budget}" aria-valuenow="${Math.min(spent, budget)}" aria-valuetext="${escape(valueText)}"><div class="meter-label"><span class="meter-text">${caption}<strong class="meter-value">${escape(moneyText(spent))}</strong> <span class="meter-of">of ${escape(moneyText(budget))}${held > 0 ? ` · ${escape(moneyText(held))} held` : ''}</span></span>${end ? `<span class="meter-end">${end}</span>` : ''}</div>${bar(rects)}</div>`;
}

/**
 * A stat tile that summarises one number and, with `href`, links to the list behind it; a linked tile shows a
 * chevron so it reads differently from a summary tile. Text params are escaped.
 * @param {object} options
 * @param {string} options.label
 * @param {string|number} options.value Already formatted, for example `money(12.4)`.
 * @param {string} [options.detail]
 * @param {string} [options.detailHtml] Markup instead of `detail`; the caller escapes it.
 * @param {string} [options.href] In-app link.
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'|'accent'} [options.tone] Colours the label glyph.
 * @param {string} [options.icon] Glyph before the label.
 * @param {boolean} [options.quiet] Mutes the value, for a dash or a placeholder rather than a number.
 * @param {boolean} [options.text] Sets a word value (for example "Not reported") smaller than a number.
 * @param {string} [options.className] Extra classes on the tile.
 * @param {{ icon?: (name: string) => string }} [render] Glyph renderer; defaults to core/icons.js.
 * @returns {string}
 */
export function stat({ label = '', value = '', detail, detailHtml, href, tone, icon: glyph, quiet = false, text = false, className } = {}, { icon: draw = icon } = {}) {
  const extra = present(detailHtml) ? html(detailHtml) : present(detail) ? escape(detail) : '';
  const inner = `<span class="stat-label">${glyph ? draw(glyph) : ''}${escape(label)}</span><strong class="stat-value${text ? ' is-text' : ''}"${quiet ? ' data-quiet' : ''}>${escape(value)}</strong>${extra ? `<span class="stat-detail">${extra}</span>` : ''}`;
  const target = linkTarget(href, false);
  const classes = `stat${present(className) ? ` ${escape(className)}` : ''}`;
  return target ? `<a class="${classes}" href="${escape(target)}"${toneAttr(tone)}>${inner}<span class="stat-go" aria-hidden="true">${draw('chevron')}</span></a>` : `<div class="${classes}"${toneAttr(tone)}>${inner}</div>`;
}

/**
 * Keyboard key caps. A string is split on spaces into a sequence (`'g n'`); an array is used as given.
 * @param {string|string[]} keys
 * @returns {string}
 */
export function kbd(keys) {
  const list = (Array.isArray(keys) ? keys : String(keys ?? '').split(/\s+/)).map(key => String(key)).filter(Boolean);
  return `<span class="kbd-group">${list.map(key => `<kbd class="kbd">${escape(key)}</kbd>`).join('')}</span>`;
}

/**
 * An avatar. People are round with initials; agents are square with the bot glyph. The tone follows from the name.
 * @param {object} options
 * @param {string} options.name Escaped; also the accessible name.
 * @param {'person'|'agent'} [options.kind] Defaults to `person`.
 * @param {'sm'|'md'|'lg'|'xl'} [options.size]
 * @returns {string}
 */
export function avatar({ name = '', kind = 'person', size } = {}) {
  const text = String(name ?? '');
  const words = text.split(/[\s._@-]+/).filter(Boolean);
  const initials = words.slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase() || '?';
  const tone = avatarTones[Array.from(text).reduce((sum, char) => sum + char.codePointAt(0), 0) % avatarTones.length];
  const agent = kind === 'agent';
  const classes = `avatar${['sm', 'lg', 'xl'].includes(size) ? ` ${size}` : ''}`;
  const labelText = agent ? `${text || 'Agent'} (agent)` : text || 'Unknown person';
  return `<span class="${classes}"${agent ? ' data-kind="agent"' : ''} data-tone="${tone}" role="img" aria-label="${escape(labelText)}" title="${escape(text)}">${agent ? icon('bot') : escape(initials)}</span>`;
}

/**
 * An ARIA tablist. Tab ids are `<id>-tab-<item>` and each tab controls `<id>-panel-<item>` (the session view keeps
 * `evidence-tab-*` and `evidence-panel-*` with `id: 'evidence'`). The selected tab (the first when none is marked)
 * is the only one in the tab order; the view handles arrow keys. Labels are escaped.
 * @param {object} options
 * @param {string} options.id
 * @param {string} options.label Accessible name of the tablist.
 * @param {{id: string, label: string, icon?: string, count?: number|null, selected?: boolean}[]} options.items
 * @param {string} [options.action] Value of `data-action` on every tab; the tab id is in `data-id`.
 * @returns {string}
 */
export function tabs({ id = 'tabs', label = '', items = [], action } = {}) {
  const selected = items.findIndex(item => item.selected);
  const current = selected >= 0 ? selected : 0;
  const buttons = items.map((item, index) => {
    const on = index === current;
    return `<button type="button" role="tab" class="tab${on ? ' selected' : ''}" id="${escape(`${id}-tab-${item.id}`)}" aria-controls="${escape(`${id}-panel-${item.id}`)}" aria-selected="${on ? 'true' : 'false'}" tabindex="${on ? '0' : '-1'}"${actionAttrs(action, { id: item.id })}>${item.icon ? icon(item.icon) : ''}${escape(item.label)}${count(item.count)}</button>`;
  }).join('');
  return `<div class="tabs" role="tablist" aria-label="${escape(label)}">${buttons}</div>`;
}

/**
 * A segmented control for one filter or view switch. Items with `href` are links (`aria-current="true"` when
 * selected); otherwise toggle buttons with `aria-pressed` and `data-id`. Labels are escaped.
 * @param {object} options
 * @param {string} options.label Accessible name of the group.
 * @param {{id: string, label: string, count?: number|null, selected?: boolean, href?: string, icon?: string}[]} options.items
 * @param {string} [options.action] Value of `data-action` on button items.
 * @returns {string}
 */
export function segmented({ label = '', items = [], action } = {}) {
  const parts = items.map(item => {
    const inner = `${item.icon ? icon(item.icon) : ''}${escape(item.label)}${count(item.count)}`;
    const target = linkTarget(item.href, false);
    if (target) return `<a class="segment" href="${escape(target)}"${item.selected ? ' aria-current="true"' : ''}${dataAttrs({ id: item.id })}>${inner}</a>`;
    return `<button type="button" class="segment" aria-pressed="${item.selected ? 'true' : 'false'}"${actionAttrs(action, { id: item.id })}>${inner}</button>`;
  }).join('');
  return `<div class="segmented" role="group" aria-label="${escape(label)}">${parts}</div>`;
}

/**
 * A native `<details>` disclosure. `summary` is text; `body` is HTML.
 * @param {object} options
 * @param {string} options.summary
 * @param {string|string[]} [options.body] HTML.
 * @param {boolean} [options.open]
 * @param {string} [options.id]
 * @param {boolean} [options.plain] Drops the border, for inline "show more" use.
 * @param {boolean} [options.remembered] Opening it runs the `fold` action, which remembers the choice under `id`.
 * @returns {string}
 */
export function disclosure({ summary = '', body, open = false, id, plain = false, remembered = false } = {}) {
  return `<details class="disclosure${plain ? ' plain' : ''}"${idAttr(id)}${open ? ' open' : ''}><summary${remembered ? ` data-action="fold" data-id="${escape(id)}"` : ''}><span class="disclosure-summary">${escape(summary)}</span>${icon('chevron-down')}</summary><div class="disclosure-body">${html(body)}</div></details>`;
}

/**
 * A card that shows only its title and one line until a person opens it, for what they rarely need. The page finds it
 * by `id` to keep it open across a refresh; opening it runs the `fold` action, which remembers the choice.
 * @param {object} options
 * @param {string} options.id
 * @param {string} options.title
 * @param {string} [options.icon] Glyph before the title.
 * @param {string|number|null} [options.total] Count after the title.
 * @param {string} [options.note] HTML. What a person learns without opening it.
 * @param {string|string[]} [options.body] HTML.
 * @param {boolean} [options.flush] Removes the body padding, for lists and tables.
 * @param {boolean} [options.open]
 * @returns {string}
 */
export function foldCard({ id, title, icon: glyph, total, note = '', body, flush = false, open = false }) {
  return `<details class="card fold${flush ? ' flush' : ''}"${idAttr(id)}${open ? ' open' : ''}><summary class="fold-summary" data-action="fold" data-id="${escape(id)}"><h3 class="card-title" id="${escape(id)}-title">${glyph ? icon(glyph) : ''}${escape(title)}${count(total)}</h3>${note ? `<span class="fold-note">${html(note)}</span>` : ''}${icon('chevron-down')}</summary><div class="card-body">${html(body)}</div></details>`;
}

/**
 * A definition list of facts. Each pair is `[term, value]` or `{ term, value }`; the term is text and the value is
 * HTML (format and escape it first). A null or undefined value shows a dash.
 * @param {([string, string|null|undefined] | {term: string, value: string|null|undefined})[]} pairs
 * @param {object} [options]
 * @param {boolean} [options.rows] Lays the pairs out as label and value rows instead of a grid.
 * @returns {string}
 */
export function dl(pairs = [], { rows = false } = {}) {
  const items = (pairs || []).map(pair => Array.isArray(pair) ? { term: pair[0], value: pair[1] } : pair || {}).map(({ term, value }) => `<div class="fact"><dt>${escape(term)}</dt><dd>${value === null || value === undefined || value === '' ? '<span class="subtle">—</span>' : html(value)}</dd></div>`).join('');
  return `<dl class="facts${rows ? ' rows' : ''}">${items}</dl>`;
}

/**
 * A data table in a horizontally scrollable, focusable region. Column labels and the caption are text; cells
 * are HTML keyed by column. Numeric columns are right-aligned and tabular. `empty` (HTML) shows when there are
 * no rows.
 * @param {object} options
 * @param {string} options.caption Accessible name of the table (visually hidden).
 * @param {{key: string, label: string, numeric?: boolean}[]} options.columns
 * @param {Record<string, string>[]} [options.rows]
 * @param {string} [options.empty] HTML.
 * @param {boolean} [options.compact]
 * @param {boolean} [options.contained] Scrolls vertically inside the region so the header stays in view.
 * @param {boolean} [options.rowHeader] Renders the first column as row headers (`<th scope="row">`).
 * @param {boolean} [options.region] Makes a captioned table a focusable scroll region; defaults to true. Pass false
 *   when the table never scrolls sideways, so it adds no tab stop.
 * @param {string} [options.className] Extra classes on the wrapper.
 * @returns {string}
 */
export function table({ caption = '', columns = [], rows = [], empty, compact = false, contained = false, rowHeader = false, region: scrolls = true, className } = {}) {
  const head = columns.map(column => `<th scope="col"${column.numeric ? ' class="num"' : ''}>${escape(column.label)}</th>`).join('');
  const cell = (column, index, value) => rowHeader && index === 0 ? `<th scope="row"${column.numeric ? ' class="num"' : ''}>${value}</th>` : `<td${column.numeric ? ' class="num"' : ''}>${value}</td>`;
  const body = rows.length
    ? rows.map(row => `<tr>${columns.map((column, index) => cell(column, index, html(row?.[column.key]))).join('')}</tr>`).join('')
    : `<tr><td class="table-empty" colspan="${Math.max(1, columns.length)}">${present(html(empty)) ? html(empty) : 'Nothing to show.'}</td></tr>`;
  const region = present(caption) && scrolls ? ` role="region" tabindex="0" aria-label="${escape(caption)}"` : '';
  return `<div class="table-wrap${contained ? ' contained' : ''}${present(className) ? ` ${escape(className)}` : ''}"${region}><table class="table${compact ? ' compact' : ''}">${present(caption) ? `<caption class="sr-only">${escape(caption)}</caption>` : ''}<thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

/**
 * A relative time ("5 min ago") inside `<time>` with the ISO value and the absolute date in `title`.
 * Returns '' for a missing value and the escaped raw text for an invalid one.
 * @param {string|number|Date|null|undefined} iso
 * @returns {string}
 */
export function timeAgo(iso) {
  return timeElement(iso, 'relative');
}

/**
 * An absolute date and time (`30-09-2026 21:30`) inside `<time>` with the ISO value.
 * Returns '' for a missing value and the escaped raw text for an invalid one.
 * @param {string|number|Date|null|undefined} iso
 * @returns {string}
 */
export function timeAt(iso) {
  return timeElement(iso, 'absolute');
}

/**
 * The one money field for a budget: a `US$` prefix, the amount written in the number format in use (`5,00` in nl-NL),
 * `inputmode="decimal"`, and both a comma and a full stop accepted (read it back with `format.parseAmount`). `value`
 * is a number or the text a person already typed; `attrs` is extra, already escaped attribute markup (for example
 * `aria-describedby`); `required: false` is for an amount a person may leave empty.
 * @param {{ id: string, name: string, value?: number|string, attrs?: string, required?: boolean }} options
 * @returns {string}
 */
export function budgetInput({ id, name, value, attrs = '', required = true } = {}) {
  const text = typeof value === 'number' ? format.amountText(value) : String(value ?? '');
  return `<span class="money-input"><span class="money-input-prefix" aria-hidden="true">US$</span><input id="${escape(id)}" name="${escape(name)}" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${escape(text)}"${required ? ' required' : ''}${attrs ? ` ${attrs}` : ''}></span>`;
}

/**
 * The one empty state of every Ploeg page while no Ploeg connection is configured: the same card, title, body and
 * Environment link on Now, Work, Proposed, Runs, Activity and Insights.
 * @returns {string}
 */
export function ploegUnconfigured() {
  return `<div class="card ploeg-unconfigured">${emptyState({ icon: 'settings', title: 'Ploeg is not connected', body: '<p>An administrator connects Ploeg in the workbench configuration. Environment shows what is missing.</p>', actions: button({ label: 'Open Environment', icon: 'settings', href: '#settings/environment' }) })}</div>`;
}

/**
 * What a connection page shows in place of its form when Ploeg refused to list the connections: the install value
 * that opts the installation in, or Ploeg's own words for any other refusal.
 * @param {object} options
 * @param {{ code: string, message: string, install: string|null }} options.refused
 * @param {string} options.name The forge or tracker the page connects.
 * @param {string} options.action The action of its **Check again** button.
 * @returns {string}
 */
export function connectionsRefused({ refused, name, action }) {
  const body = refused.install
    ? `<p>The person who installed Unfold turns this on with one setting. Send them the setting below, then check again.</p>${disclosure({ summary: 'The setting', plain: true, body: `<p><code>${escape(refused.install)}</code></p><p>${escape(refused.message)}</p>` })}`
    : `<p>${escape(refused.message)} (${escape(refused.code)})</p>`;
  return callout({ tone: refused.install ? 'attention' : 'danger', title: refused.install ? `${name} cannot be connected from this screen yet` : `Unfold could not read the ${name} connections`, body, actions: button({ label: 'Check again', icon: 'refresh', size: 'sm', action }) });
}

/**
 * What a Connect page shows while this Ploeg cannot make the connection from the screen, or did not say whether it can.
 * @param {object} options
 * @param {string} options.name The product people connect, such as ClickUp.
 * @param {boolean | null} options.served False when this Ploeg cannot, null when Unfold could not ask.
 * @param {string} options.action The `data-action` that reads the page again.
 * @returns {string}
 */
export function connectNotServed({ name, served, action }) {
  if (served === null) return callout({ tone: 'attention', title: `Unfold could not check whether ${name} can be connected`, body: '<p>Try again in a minute.</p>', actions: button({ label: 'Check again', icon: 'refresh', size: 'sm', action }) });
  return callout({ tone: 'neutral', title: `${name} cannot be connected from this screen yet`, body: `<p>This installation runs a version that cannot do it. The person who installed Unfold can connect ${escape(name)} in its configuration.</p>`, actions: button({ label: 'Open Connections', href: '#settings/connections', size: 'sm' }) });
}

/**
 * What a connect page says for a forge or tracker this installation does not let people connect.
 * @param {{ name: string }} notice
 * @returns {string}
 */
export function connectNotOffered({ name }) {
  return callout({ tone: 'neutral', title: `This installation does not connect ${name}`, body: '<p>The person who installed Unfold can allow it in the settings.</p>', actions: button({ label: 'Open Connections', href: '#settings/connections', size: 'sm' }) });
}

/** The one demo disclaimer for Ploeg's illustrative records, on every Ploeg page and Environment. */
export const demoRecordsText = 'Illustrative records · no model calls, no spend';

/** The demo disclaimer where a person starts a session, which runs real Git changes and checks in the demo. */
export const demoSessionsText = 'Demo sessions run real Git changes and checks · no model calls, no spend';

/**
 * The one-line demo disclaimer: a hatched DEMO tag and the text (escaped), in the same inline layout everywhere.
 * Pages drop it below 720 px, where the top bar's DEMO badge already says it; dialogs keep it.
 * @param {string} [text] Defaults to `demoRecordsText`.
 * @returns {string}
 */
export function demoNote(text = demoRecordsText) {
  return `<p class="demo-note"><span class="demo-note-tag">Demo</span><span>${escape(text)}</span></p>`;
}

/**
 * A single row of controls (filters, refresh) that wraps on narrow screens. `html` is markup.
 * @param {string|string[]} markup
 * @returns {string}
 */
export function toolbar(markup) {
  return `<div class="toolbar">${html(markup)}</div>`;
}

/**
 * A list row: a link with `href`, a button with `action`, otherwise a plain row. `title` is text; `lead`
 * (status glyph), `meta` (second line) and `trail` (time, chips) are HTML. `selected` sets `aria-current="true"`.
 * Pass `data: { unread: true }` for the unread dot; the row then also says "New since your last visit." to screen readers.
 * @param {object} options
 * @param {string} [options.href]
 * @param {string} [options.action]
 * @param {Record<string, string|number|boolean>} [options.data]
 * @param {boolean} [options.selected]
 * @param {string|string[]} [options.lead] HTML.
 * @param {string} options.title
 * @param {string|string[]} [options.meta] HTML.
 * @param {string|string[]} [options.trail] HTML.
 * @param {string} [options.id]
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'|'accent'} [options.tone] Colours the lead glyph.
 * @returns {string}
 */
export function listRow({ href, action, data, selected = false, lead, title = '', meta, trail, id, tone } = {}) {
  const note = data?.unread ? '<span class="sr-only">New since your last visit.</span>' : '';
  const facts = `${html(meta)}${note}`;
  const inner = `<span class="list-row-lead">${html(lead)}</span><span class="list-row-main"><span class="list-row-title">${escape(title)}</span>${present(facts) ? `<span class="list-row-meta">${facts}</span>` : ''}</span><span class="list-row-trail">${html(trail)}</span>`;
  const common = `${idAttr(id)}${selected ? ' aria-current="true"' : ''}${toneAttr(tone)}`;
  const target = linkTarget(href, false);
  if (target) return `<a class="list-row" href="${escape(target)}"${common}${actionAttrs(action, data)}>${inner}</a>`;
  if (present(action)) return `<button type="button" class="list-row"${common}${actionAttrs(action, data)}>${inner}</button>`;
  return `<div class="list-row"${common}${dataAttrs(data)}>${inner}</div>`;
}
