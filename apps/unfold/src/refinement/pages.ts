const folders = /^(pages?|screens?|views?|routes?)$/i;
const pageFile = /^(?!.*\.(?:test|spec|stories|d)\.[a-z]+$).+\.(?:[jt]sx|vue|svelte|astro|html?|php)$/i;
const routeFile = /^\+?page\.(?:[jt]sx|svelte)$/i;
const partFolder = /^(components?|partials?|layouts?|hooks|utils|lib|_.*)$/i;
const everyApplication = /^(?:_.*|\+?(?:layout|error|loading|template)|index\.routes|routes?|not-?found|404|500|.*layout)\.[a-z.]+$/i;

const wrongAddress = /\b(?:page|pagina|seite|página)\b.*(?:not found|niet gevonden|nicht gefunden|introuvable|no encontrada)|\bnot.?found\b.*\bpage\b|\b404\b|^(?:not found|niet gevonden|nicht gefunden)$/i;
const wrongAddressFile = /(?:^|\/)(?:not[-_]?found|404)\.[a-z.]+$/i;
/** Whether something is the page for an address that does not exist, which every application has, by its name or by the files it stands in. */
export const isWrongAddress = (name: string, paths: string[] = []): boolean => wrongAddress.test(name.trim()) || (paths.length > 0 && paths.every(path => wrongAddressFile.test(path)));

/** The files that are a page of the prototype by where they stand: in a folder for pages, or as a page file of their framework. Without any, every HTML file is one. Pages that every application has, such as the one for a wrong address, are left out. */
export function pagePaths(paths: string[]): string[] {
  const pages = paths.filter(path => {
    const parts = path.split('/'), name = parts.pop()!;
    if (everyApplication.test(name)) return false;
    if (routeFile.test(name)) return true;
    const at = parts.findLastIndex(part => folders.test(part));
    return at >= 0 && pageFile.test(name) && !parts.slice(at + 1).some(part => partFolder.test(part));
  });
  return pages.length ? pages : paths.filter(path => /\.html?$/i.test(path) && !everyApplication.test(path.split('/').at(-1)!));
}
