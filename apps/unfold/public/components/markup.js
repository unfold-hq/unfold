import { escape, safeUrl } from '../core/dom.js';

const toneNames = new Set(['neutral', 'live', 'attention', 'review', 'success', 'danger', 'severe', 'accent']);
export const html = value => Array.isArray(value) ? value.join('') : value === undefined || value === null || value === false ? '' : String(value);
export const present = value => value !== undefined && value !== null && value !== false && value !== '';
export const toneOf = value => toneNames.has(value) ? value : 'neutral';
export const toneAttr = value => toneNames.has(value) ? ` data-tone="${value}"` : '';
export const attr = (name, value) => value === undefined || value === null || value === false ? '' : value === true ? ` ${name}` : ` ${name}="${escape(value)}"`;
export const idAttr = value => present(value) ? ` id="${escape(value)}"` : '';

export function dataAttrs(data) {
  if (!data || typeof data !== 'object') return '';
  return Object.entries(data).map(([key, value]) => {
    const name = String(key).replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`).replace(/[^a-z0-9-]/g, '');
    return name ? attr(`data-${name}`, value) : '';
  }).join('');
}

export function actionAttrs(action, data) {
  return `${present(action) ? ` data-action="${escape(action)}"` : ''}${dataAttrs(data)}`;
}

const inAppOrigin = 'http://in-app.invalid';

function inAppPath(text) {
  if (!/^(#|\?|\/(?![/\\]))/.test(text) || /[\u0000-\u001f\u007f\\]/.test(text)) return false;
  try { return new URL(text, `${inAppOrigin}/`).origin === inAppOrigin; } catch { return false; }
}

const desktopAppSchemes = new Set(['claude:', 'claude-cli:', 'vscode:', 'vscode-insiders:', 't3code:', 'ntfy:']);

/** The address when it opens Claude Code, the Claude app, VS Code, T3 Code or the ntfy app on the reader's device, otherwise null. */
export function desktopAppLink(href) {
  try { const url = new URL(href); return desktopAppSchemes.has(url.protocol) ? url.href : null; } catch { return null; }
}

export function linkTarget(href, external) {
  if (!present(href)) return null;
  const text = String(href);
  if (!external && inAppPath(text)) return text;
  return safeUrl(text);
}

export function externalAttrs(external) {
  return external ? ' target="_blank" rel="noopener noreferrer"' : '';
}

export const newTab = '<span class="sr-only"> (opens in a new tab)</span>';
