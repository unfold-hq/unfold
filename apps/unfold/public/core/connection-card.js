import { escape } from './dom.js';
import { badge } from './ui.js';

/**
 * One row of a card on the Connections page: what is connected, what it is good for, how it does and what a person can
 * do about it. `text` lines are plain text; `actions` is markup.
 * @param {{ name: string, text?: string[], state?: { tone: string, label: string, glyph?: string } | null, actions?: string }} row
 */
export function connectionRow({ name, text = [], state = null, actions = '' }) {
  const lines = text.filter(Boolean).map(line => `<p class="connect-list-route">${escape(line)}</p>`).join('');
  return `<li class="connect-list"><div class="connect-list-main"><h3 class="connect-list-name">${escape(name)}</h3>${lines}</div>${state ? badge({ ...state, size: 'sm' }) : ''}${actions ? `<div class="connect-list-actions">${actions}</div>` : ''}</li>`;
}

/**
 * One card of the Connections page, which holds the connections that serve one purpose: whom they are for, the rows, and
 * below them what is left to connect. `body` takes the place of the rows; `more` is markup.
 * @param {{ id: string, title: string, subtitle: string, rows?: string[], body?: string, more?: string }} card
 */
export function connectionCard({ id, title, subtitle, rows = [], body = '', more = '' }) {
  return `<section class="card settings-card" aria-labelledby="${id}"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="${id}">${escape(title)}</h2><p class="card-subtitle">${escape(subtitle)}</p></div></header>${rows.length ? `<ul class="connect-lists">${rows.join('')}</ul>` : body}${more}</section>`;
}

/** The foot of a card: a word and the buttons to what is not connected yet. `buttons` is markup. */
export const connectMoreFooter = (label, buttons) => `<footer class="settings-card-footer setup-more"><p class="settings-card-note">${escape(label)}</p>${buttons}</footer>`;
