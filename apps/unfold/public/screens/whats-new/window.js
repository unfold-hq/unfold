import { language } from '../../core/language.js';
import { escape } from '../../core/dom.js';
import { compareVersions, releasesUrl, unseenReleases } from '../../core/changelog.js';
import { date } from '../../core/format.js';
import { markdown } from '../../core/markdown.js';
import { badge, button, dialogFrame, note, openRow, row, rows, section, stack, toast } from '../../core/ui.js';

const kinds = { added: 'Added', changed: 'Changed', deprecated: 'Deprecated', removed: 'Removed', fixed: 'Fixed', security: 'Security' };
const order = Object.keys(kinds);
const version = number => `<span class="num">${escape(number)}</span>`;

function change({ summary, details, type, highlight, example, nl, examplenl }) {
  const dutch = nl && /^nl(?:-|$)/i.test(language);
  const sample = dutch && examplenl ? examplenl : example;
  if (sample) {
    const label = dutch && examplenl ? 'Bekijk voorbeeld' : 'Show me';
    const body = `<div class="prose" data-private><p lang="${dutch && examplenl ? 'nl' : 'en'}">${escape(sample)}</p>${details ? markdown(details, { baseLevel: 4 }) : ''}</div>`;
    return openRow({ title: dutch ? nl : summary, meta: `${escape(kinds[type] ?? type)} · ${label}`, open: Boolean(highlight), body });
  }
  if (dutch) summary = nl;
  const line = { title: summary, meta: escape(kinds[type] ?? type) };
  return details ? openRow({ ...line, open: Boolean(highlight), body: `<div class="prose" data-private>${markdown(details, { baseLevel: 4 })}</div>` }) : row(line);
}

const inOrder = changes => changes.toSorted((a, b) => Number(Boolean(b.highlight)) - Number(Boolean(a.highlight)) || order.indexOf(a.type) - order.indexOf(b.type));
const lines = changes => rows(inOrder(changes).map(change), { framed: true });

const release = (entry, unread) => section({
  title: entry.version, level: 3, description: entry.date ? date(entry.date) : '', body: lines(entry.changes),
  actions: [unread ? badge({ label: 'New', tone: 'accent', size: 'sm' }) : '', button({ label: 'On GitHub', variant: 'ghost', size: 'sm', external: true, href: `${releasesUrl}/tag/unfold-v${encodeURIComponent(entry.version)}`, ariaLabel: `Unfold ${entry.version} on GitHub` })],
});

/** The inside of What's new: the releases this person has not read first, then earlier ones, then what is not released yet. */
export function whatsNewMarkup(changelog, seen) {
  const unread = new Set(unseenReleases(changelog, seen).map(entry => entry.version));
  const releases = (changelog?.releases ?? []).filter(entry => entry.changes.length && compareVersions(entry.version, changelog.version) <= 0);
  const next = changelog?.unreleased?.length ? section({ title: 'Not released yet', level: 3, body: lines(changelog.unreleased) }) : '';
  return dialogFrame({
    title: 'What’s new in Unfold', titleId: 'whats-new-title', answers: true,
    subtitleHtml: unread.size ? `What changed since you last looked. You are on ${version(changelog.version)}.` : `You are on ${version(changelog?.version ?? '')}.`,
    body: releases.length || next ? stack([...releases.map(entry => release(entry, unread.has(entry.version))), next], { gap: 'xl' }) : note({ text: 'No release notes yet. Every release is listed with its commits on GitHub.' }),
    actions: [button({ label: 'All releases on GitHub', variant: 'ghost', href: releasesUrl, external: true }), button({ label: 'Got it', variant: 'primary', type: 'submit', autofocus: true })],
  });
}

/** The notice that a newer version is deployed than the one this page runs. */
export const updateNoticeMarkup = deployed => toast({
  role: 'status', html: `Unfold ${version(deployed)} is deployed. Reload to use it.`,
  actions: [button({ label: 'Reload', size: 'sm', action: 'reload-app' }), button({ label: 'Later', variant: 'ghost', size: 'sm', action: 'dismiss-update' })],
});
