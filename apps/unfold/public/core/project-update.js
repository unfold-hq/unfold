import { language as pageLanguage } from './language.js';

/** The periods a person can choose for an update, in days. */
export const updatePeriods = Object.freeze([7, 14, 30]);

const words = Object.freeze({
  en: { name: 'English', done: 'Done', undone: 'Taken out again', asked: 'Needs an answer', stopped: 'Cannot go on yet', review: 'Finished and being checked', working: 'In progress', nothing: 'Nothing was finished in this period.' },
  nl: { name: 'Nederlands', done: 'Klaar', undone: 'Weer teruggedraaid', asked: 'Wacht op een antwoord', stopped: 'Kan nog niet verder', review: 'Gemaakt en wordt nagekeken', working: 'Mee bezig', nothing: 'In deze periode is niets afgerond.' },
});
/** The languages an update can have, as choices of a list. */
export const updateLanguages = Object.freeze(Object.entries(words).map(([value, { name: label }]) => ({ value, label })));

const locales = { en: 'en-GB', nl: 'nl-NL' };

/** The language an update starts in: that of a Dutch page, otherwise Dutch for a browser set to Dutch and English for every other. */
export const updateLanguage = (language = pageLanguage === 'en' ? globalThis.navigator?.language : pageLanguage) => /^nl\b/i.test(language ?? '') ? 'nl' : 'en';

function period({ since, until }, language) {
  return new Intl.DateTimeFormat(locales[language], { day: 'numeric', month: 'long', year: 'numeric' }).formatRange(new Date(since), new Date(until));
}

/** An update as plain text that can be pasted into a mail, a chat or a task: a heading per kind of news, and under each title what a reader needs to know. */
export function updateText(update, language = 'en') {
  const said = words[language];
  const part = kind => update[kind].length ? [`${said[kind]}\n${update[kind].map(({ title, note }) => `- ${title}${note ? `\n  ${note}` : ''}`).join('\n')}`] : [];
  return [`${update.name}, ${period(update, language)}`, ...(update.done.length ? part('done') : [said.nothing]), ...['undone', 'asked', 'stopped', 'review', 'working'].flatMap(part)].join('\n\n');
}
