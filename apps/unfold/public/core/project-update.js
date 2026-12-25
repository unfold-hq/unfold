import { escape } from './dom.js';
import { button, callout, iconButton, skeleton } from './ui.js';

/** The periods a person can choose for an update, in days. */
export const updatePeriods = Object.freeze([7, 14, 30]);

const words = Object.freeze({
  en: { name: 'English', done: 'Done', undone: 'Taken out again', asked: 'Needs an answer', stopped: 'Cannot go on yet', review: 'Finished and being checked', working: 'In progress', nothing: 'Nothing was finished in this period.' },
  nl: { name: 'Nederlands', done: 'Klaar', undone: 'Weer teruggedraaid', asked: 'Wacht op een antwoord', stopped: 'Kan nog niet verder', review: 'Gemaakt en wordt nagekeken', working: 'Mee bezig', nothing: 'In deze periode is niets afgerond.' },
});
const locales = { en: 'en-GB', nl: 'nl-NL' };

/** The language an update starts in: Dutch for a browser set to Dutch, English for every other. */
export const updateLanguage = (language = globalThis.navigator?.language) => /^nl\b/i.test(language ?? '') ? 'nl' : 'en';

function period({ since, until }, language) {
  return new Intl.DateTimeFormat(locales[language], { day: 'numeric', month: 'long', year: 'numeric' }).formatRange(new Date(since), new Date(until));
}

/** An update as plain text that can be pasted into a mail, a chat or a task: a heading per kind of news, and under each title what a reader needs to know. */
export function updateText(update, language = 'en') {
  const said = words[language];
  const part = kind => update[kind].length ? [`${said[kind]}\n${update[kind].map(({ title, note }) => `- ${title}${note ? `\n  ${note}` : ''}`).join('\n')}`] : [];
  return [`${update.name}, ${period(update, language)}`, ...(update.done.length ? part('done') : [said.nothing]), ...['undone', 'asked', 'stopped', 'review', 'working'].flatMap(part)].join('\n\n');
}

function left({ truncated, unread }) {
  const missing = [truncated ? 'Only the newest work of this project was read, so older work can be missing.' : '', unread ? 'Some work could not be read, or is done by Teams you are not in.' : ''].filter(Boolean);
  return missing.length ? `<p class="meta">${escape(missing.join(' '))}</p>` : '';
}

/**
 * The sheet that shows an update to read, change and copy. `update` is null while Unfold reads it.
 * @param {{ name: string, days: number, language: string, update?: object | null, error?: string }} model
 */
export function updateSheet({ name, days, language, update = null, error = '' }) {
  const options = (values, chosen) => values.map(([value, label]) => `<option value="${escape(String(value))}"${value === chosen ? ' selected' : ''}>${escape(label)}</option>`).join('');
  const body = error ? callout({ tone: 'danger', title: 'Could not write the update', body: `<p>${escape(error)}</p>` })
    : update ? `<div class="field"><label class="field-label" for="update-text">The update</label><textarea id="update-text" data-private rows="18" aria-describedby="update-hint">${escape(updateText(update, language))}</textarea></div>${left(update)}`
      : skeleton({ rows: 6, variant: 'text' });
  return `<div class="sheet project-form"><header class="dialog-header sheet-header"><div class="sheet-heading"><h2 id="confirm-title">Update on ${escape(name)}</h2></div>${iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body sheet-body">
    <p id="update-hint">For your client or your colleagues: what was done, what waits and what is in progress. Unfold adds no price, code or link. Agents wrote the explanations, so read it before you send it.</p>
    <div class="project-update-choices"><div class="field"><label class="field-label" for="update-days">Period</label><select id="update-days">${options(updatePeriods.map(value => [value, `Last ${value} days`]), days)}</select></div>
    <div class="field"><label class="field-label" for="update-language">Headings in</label><select id="update-language">${options(Object.entries(words).map(([key, { name: label }]) => [key, label]), language)}</select></div></div>
    ${body}</div>
    <footer class="dialog-footer">${button({ label: 'Close', action: 'close-dialog' })}${button({ label: 'Copy', icon: 'copy', variant: 'primary', action: 'project-update-copy', disabled: !update })}</footer></div>`;
}
