const cookie = 'unfold_language';
const page = globalThis.document?.documentElement;

/** The language this page is written in, a language code such as `en` or `nl`. */
export const language = page?.lang || 'en';

/** The locale that writes the names of days and months in that language; amounts and dates in digits follow core/format.js. */
export const wordLocale = language === 'en' ? 'en-GB' : language;

/** The languages Unfold can open in, each by its own name. A checkout without the browser build has English only. */
export const offeredLanguages = (page?.dataset?.languages ?? '').split(' ').filter(Boolean).map(code => ({ code, name: new Intl.DisplayNames(code, { type: 'language' }).of(code) }))
  .map(({ code, name }) => ({ code, name: `${name.charAt(0).toUpperCase()}${name.slice(1)}` }));

/** Keeps the language for this browser and opens the page again in it: the server sends another set of files for each language. */
export function openIn(code, { document = globalThis.document, location = globalThis.location } = {}) {
  document.cookie = `${cookie}=${code}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
  location.reload();
}
