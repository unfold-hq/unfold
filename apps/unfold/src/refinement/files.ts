import { decodeWords, htmlToText, parseMime } from '../intake/mail.ts';
import type { MaterialKind, MaterialOrigin, SkippedMaterial } from './types.ts';
import { ZipError, zipEntries, type ZipEntry } from './zip.ts';

/** A file Unfold keeps for a Refinement: what the model may read, as text, a picture or a PDF. */
export type ReadyFile = { path: string; origin: MaterialOrigin; kind: MaterialKind; mediaType: string; content: Buffer };
/** What became of dropped files: those that are kept and those that are not, with the reason. */
export type Unpacked = { files: ReadyFile[]; skipped: SkippedMaterial[] };

/** The most one upload, one kept text of the context and of the prototype, one picture or PDF, and all kept files of a Refinement may be, in bytes, and how many files it keeps. */
export const materialLimits = Object.freeze({ upload: 40 * 1024 * 1024, text: 512 * 1024, prototype: 3 * 1024 * 1024, picture: 5 * 1024 * 1024, pdf: 20 * 1024 * 1024, total: 48 * 1024 * 1024, files: 1500, unpacked: 200 * 1024 * 1024 });

const textual = new Set(['md', 'mdx', 'txt', 'json', 'csv', 'tsv', 'yaml', 'yml', 'xml', 'html', 'htm', 'css', 'scss', 'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'vue', 'svelte', 'astro', 'php', 'py', 'rb', 'go', 'java', 'kt', 'cs', 'swift', 'dart', 'sql', 'graphql', 'gql', 'prisma', 'toml', 'ini', 'vtt', 'srt', 'rst', 'adoc', 'feature', 'liquid', 'twig', 'erb', 'hbs', 'puml', 'mmd', 'c4']);
const pictures: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
const builtFolders = /(?:^|\/)(node_modules|bower_components|vendor|dist|build|out|coverage|\.next|\.nuxt|\.output|\.svelte-kit|\.turbo|\.cache|\.git|\.idea|\.vscode|__MACOSX|storybook-static|playwright-report|test-results)\//;
const lockfiles = /(?:^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|composer\.lock|Gemfile\.lock|poetry\.lock|uv\.lock|\.DS_Store|Thumbs\.db)$/;
const secretFiles = /(?:^|\/)(\.env(?!\.example$|\.sample$)[^/]*|[^/]*\.(?:pem|key|p12|pfx|keystore|jks)|id_(?:rsa|ed25519|ecdsa)[^/]*|\.npmrc|\.netrc|credentials[^/]*\.json|service-account[^/]*\.json)$/i;
const kitComponents = /(?:^|\/)components\/ui\//;

const extension = (path: string) => /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase() ?? '';

function decoded(content: Buffer): string | null {
  if (content.length >= 2 && content[0] === 0xff && content[1] === 0xfe) return new TextDecoder('utf-16le').decode(content);
  if (content.subarray(0, 8000).includes(0)) return null;
  const text = content.toString('utf8');
  return (text.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(content) : text).replace(/^\uFEFF/, '');
}

const isGenerated = (path: string, text: string) => /\.min\.(js|css)$/.test(path) || (/\.(js|mjs|cjs|css)$/.test(path) && text.length > 20_000 && text.length / (text.split('\n').length) > 400);

const unescaped = (xml: string) => xml.replace(/&(amp|lt|gt|quot|apos|#x?[0-9a-f]+);/gi, (whole, name: string) => {
  if (name[0] !== '#') return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[name.toLowerCase()] ?? whole;
  const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
});
const part = (entries: ZipEntry[], path: string) => entries.find(entry => entry.path === path && entry.bytes <= materialLimits.unpacked / 4)?.read().toString('utf8') ?? '';

/** The text of a Word document: its paragraphs, headings and lists as lines, table cells split by tabs. */
export function wordText(content: Buffer): string {
  const xml = part(zipEntries(content), 'word/document.xml');
  if (!xml) throw new ZipError('This Word document holds no text Unfold can read.');
  return unescaped(xml.replace(/<w:tab\b[^>]*\/>/g, '\t').replace(/<w:br\b[^>]*\/>/g, '\n').replace(/<\/w:p>\s*<\/w:tc>/g, '\t').replace(/<\/w:(?:p|tr)>/g, '\n').replace(/<w:(?:instrText|delText)\b[^>]*>[\s\S]*?<\/w:(?:instrText|delText)>/g, '').replace(/<[^>]+>/g, '')).replace(/\n{3,}/g, '\n\n').trim();
}

const wholeRows = 60;
const shownRows = 25;

/**
 * A table as the model reads it. A short one whole; of a long one the number of rows, what each column holds, how often
 * it is empty and how many different values it has, and its first rows. Thousands of rows say nothing about what to build.
 */
export function tableText(name: string, rows: string[][]): string {
  const filled = rows.filter(row => row.some(Boolean));
  const plain = (some: string[][]) => some.map(row => row.join('\t').trimEnd()).join('\n');
  if (filled.length <= wholeRows) return `# ${name}\n${plain(filled)}`;
  const widest = Math.min(120, filled.slice(0, 200).reduce((most, row) => Math.max(most, row.length), 0));
  const head = Math.max(0, filled.slice(0, 10).findIndex(row => row.filter(Boolean).length >= Math.max(1, widest * 0.6)));
  const body = filled.slice(head + 1);
  const columns = Array.from({ length: widest }, (_, index) => {
    const values = body.map(row => row[index] ?? '').filter(Boolean);
    const counts = new Map<string, number>();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    const common = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8);
    const said = counts.size === values.length && values.length > 20 ? `all different, such as ${common.slice(0, 3).map(([value]) => value.slice(0, 60)).join('; ')}` : `${counts.size} different: ${common.map(([value, times]) => `${value.slice(0, 60)} (${times})`).join('; ')}${counts.size > common.length ? '; and more' : ''}`;
    return `- ${filled[head][index] || `column ${index + 1}`}: ${values.length ? `${body.length - values.length} empty, ${said}` : 'always empty'}`;
  });
  return `# ${name}\n${body.length} rows. What each column holds:\n${columns.join('\n')}\n\nThe first rows:\n${plain(filled.slice(0, head + 1 + shownRows))}`;
}

/** The rows of a CSV or TSV file, with quoted cells read as one. */
export function separatedRows(text: string): string[][] {
  const first = text.slice(0, text.indexOf('\n') + 1 || undefined);
  const mark = ['\t', ';', ','].map(sign => ({ sign, times: first.split(sign).length })).sort((a, b) => b.times - a.times)[0].sign;
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  const end = () => { rows.at(-1)!.push(cell.replace(/\s+/g, ' ').trim()); cell = ''; };
  for (let index = 0; index < text.length; index += 1) {
    const sign = text[index];
    if (quoted) { if (sign !== '"') cell += sign; else if (text[index + 1] === '"') { cell += '"'; index += 1; } else quoted = false; }
    else if (sign === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (sign === mark) end();
    else if (sign === '\n') { end(); rows.push([]); }
    else cell += sign;
  }
  end();
  return rows;
}

/** The sheets of an Excel workbook, each under its name as {@link tableText} puts it. */
export function workbookText(content: Buffer): string {
  const entries = zipEntries(content);
  const words = [...part(entries, 'xl/sharedStrings.xml').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(([, inner]) => unescaped([...inner.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(found => found[1]).join('')));
  const targets = new Map([...part(entries, 'xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => [/\bId="([^"]+)"/.exec(tag)?.[1] ?? '', /\bTarget="([^"]+)"/.exec(tag)?.[1] ?? '']));
  const sheets = [...part(entries, 'xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)].map(([tag]) => ({ name: unescaped(/\bname="([^"]*)"/.exec(tag)?.[1] ?? 'Sheet'), target: targets.get(/\br:id="([^"]+)"/.exec(tag)?.[1] ?? '') ?? '' }));
  const column = (reference: string) => [...reference.replace(/\d+$/, '')].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);
  const texts = sheets.map(({ name, target }) => {
    const xml = part(entries, target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    const rows = [...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(([, row]) => {
      const cells: string[] = [];
      for (const [, attributes, inner = ''] of row.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const raw = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? '';
        const type = /\bt="([^"]+)"/.exec(attributes)?.[1];
        const value = type === 's' ? words[Number(raw)] ?? '' : type === 'inlineStr' ? unescaped([...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(found => found[1]).join('')) : type === 'b' ? (raw === '1' ? 'yes' : 'no') : unescaped(raw);
        const at = Math.min(column(/\br="([A-Z]+\d+)"/.exec(attributes)?.[1] ?? '') || cells.length + 1, 200);
        while (cells.length < at - 1) cells.push('');
        cells.push(value.replace(/\s+/g, ' ').trim());
      }
      return cells;
    });
    return tableText(name, rows);
  });
  if (!texts.length) throw new ZipError('This workbook holds no sheets Unfold can read.');
  return texts.join('\n\n');
}

/** The text of the slides of a PowerPoint file, in order. */
export function slidesText(content: Buffer): string {
  const entries = zipEntries(content);
  const slides = entries.map(entry => ({ entry, number: Number(/^ppt\/slides\/slide(\d+)\.xml$/.exec(entry.path)?.[1] ?? 0) })).filter(({ number }) => number).sort((a, b) => a.number - b.number);
  if (!slides.length) throw new ZipError('This PowerPoint file holds no slides Unfold can read.');
  return slides.map(({ entry, number }) => `# Slide ${number}\n${unescaped(part(entries, entry.path).replace(/<\/a:p>/g, '\n').replace(/<[^>]+>/g, '')).replace(/\n{2,}/g, '\n').trim()}`).join('\n\n');
}

function mailText(content: Buffer): string {
  const mail = parseMime(content.toString('latin1'));
  const from = mail.from ? `${decodeWords(mail.from.name ?? '')} <${mail.from.email}>`.trim() : '';
  return [from && `From: ${from}`, mail.subject && `Subject: ${mail.subject}`, mail.attachments.length ? `Attachments, not read: ${mail.attachments.join(', ')}` : '', '', mail.text].filter((line, index) => line || index === 3).join('\n');
}

const converters: Record<string, (content: Buffer) => string> = {
  docx: wordText, xlsx: workbookText, pptx: slidesText, eml: mailText,
};

const largePage = 100_000;
const longLine = 5_000;
const shownOfLine = 800;
const ownCode = 20_000;

function withoutStyleSheets(html: string): string {
  const lower = html.toLowerCase();
  let kept = '';
  let from = 0;
  for (;;) {
    const start = lower.indexOf('<style', from);
    const end = start < 0 ? -1 : lower.indexOf('</style>', start);
    if (end < 0) return kept + html.slice(from);
    kept += html.slice(from, start);
    from = end + '</style>'.length;
  }
}

/** A large page of a prototype without what only decides how it looks, so that the reading goes to its screens. */
const pageText = (html: string) => html.length <= largePage ? html : withoutStyleSheets(html).replace(/ (?:style|d|points)="[^"]{80,}"/g, '');

/** A large page without its longest lines, of which the beginning stays. They hold a library or embedded data, unless hardly anything else is there: then they are the prototype. */
function withoutLongLines(text: string): { text: string; left: number } {
  if (text.length <= largePage) return { text, left: 0 };
  let left = 0;
  const short = text.split('\n').map(line => {
    if (line.length <= longLine) return line;
    left += line.length - shownOfLine;
    return `${line.slice(0, shownOfLine)} [the rest of this line of ${line.length} characters is left out]`;
  }).join('\n');
  return text.length - left >= ownCode ? { text: short, left } : { text, left: 0 };
}

function leftOutOf(whole: number, parts: Record<string, number>): { note?: string } {
  const named = Object.entries(parts).filter(([, count]) => count > 0).map(([what, count]) => `${count.toLocaleString('en-US')} of ${what}`);
  const read = whole - Object.values(parts).reduce((sum, count) => sum + count, 0);
  return named.length ? { note: `Unfold reads ${read.toLocaleString('en-US')} of the ${whole.toLocaleString('en-US')} characters of this page. Left out: ${named.join('; ')}.` } : {};
}

type Verdict = { file: ReadyFile; note?: string } | { why: string };

function judged(path: string, origin: MaterialOrigin, content: Buffer): Verdict {
  const kind = extension(path);
  if (secretFiles.test(path)) return { why: 'May hold a password or key, so Unfold leaves it out.' };
  if (!content.length) return { why: 'Empty.' };
  if (pictures[kind]) return content.length > materialLimits.picture ? { why: 'This picture is larger than 5 MiB.' } : { file: { path, origin, kind: 'picture', mediaType: pictures[kind], content } };
  if (kind === 'pdf') return content.length > materialLimits.pdf ? { why: 'This PDF is larger than 20 MiB.' } : { file: { path, origin, kind: 'pdf', mediaType: 'application/pdf', content } };
  let text: string | null;
  let whole = 0, styling = 0;
  if (converters[kind]) {
    try { text = converters[kind](content); } catch (error) { return { why: error instanceof ZipError ? error.message : 'Unfold could not read this file.' }; }
  } else {
    if (kind && !textual.has(kind)) return { why: `Unfold does not read .${kind} files.` };
    text = decoded(content);
    if (text === null) return { why: 'Not text.' };
    if (kind === 'html' || kind === 'htm') {
      whole = text.length;
      text = origin === 'context' ? htmlToText(text) : pageText(text);
      styling = whole - text.length;
    }
  }
  if (kind === 'csv' || kind === 'tsv') text = tableText(path.split('/').at(-1)!, separatedRows(text));
  const before = text.length;
  text = text.replace(/data:[\w.+/-]+;base64,[A-Za-z0-9+/=]{200,}/g, 'data:embedded').replace(/[A-Za-z0-9+/=]{400,}/g, '[embedded]');
  const embedded = before - text.length;
  if (!text.trim()) return { why: 'Holds no text.' };
  if (isGenerated(path, text)) return { why: 'Generated by a build, not written for this prototype.' };
  const page = origin === 'prototype' && (kind === 'html' || kind === 'htm') ? withoutLongLines(text) : { text, left: 0 };
  const bytes = Buffer.from(page.text);
  if (bytes.length > materialLimits[origin === 'prototype' ? 'prototype' : 'text']) return { why: `Longer than ${origin === 'prototype' ? '3 MiB' : '512 KiB'} of text.` };
  return { file: { path, origin, kind: 'text', mediaType: 'text/plain', content: bytes }, ...(origin === 'prototype' && whole > largePage ? leftOutOf(whole, { styling, 'pictures, fonts and other files inside it': embedded, 'very long lines, such as a library or data': page.left }) : {}) };
}

function commonFolder(paths: string[]): string {
  const [first = ''] = paths;
  const folder = first.slice(0, first.indexOf('/') + 1);
  return folder && paths.every(path => path.startsWith(folder)) ? folder : '';
}

const contextFile = (path: string) => /(?:^|\/)docs?\//i.test(path) || ['docx', 'eml', 'xlsx', 'pptx', 'pdf', 'vtt', 'srt'].includes(extension(path));

function unzipped(zip: Buffer): Unpacked {
  const entries = zipEntries(zip);
  const root = commonFolder(entries.filter(entry => !entry.path.startsWith('__MACOSX/')).map(entry => entry.path));
  const skipped = new Map<string, string>();
  const files: ReadyFile[] = [];
  let unpacked = 0;
  for (const entry of entries) {
    const path = entry.path.slice(entry.path.startsWith(root) ? root.length : 0);
    const built = builtFolders.exec(`/${path}`);
    if (built) { skipped.set(`${path.slice(0, path.indexOf(built[1]) + built[1].length)}/`, built[1] === '.git' ? 'The history of the code, not the prototype.' : 'Installed or generated, not written for this prototype.'); continue; }
    if (kitComponents.test(path)) { skipped.set(path.replace(/(components\/ui\/).*/, '$1'), 'Standard building blocks, the same in every prototype.'); continue; }
    if (lockfiles.test(path)) { skipped.set(path, 'A list of installed packages.'); continue; }
    const kind = extension(path);
    if (pictures[kind] || ['svg', 'ico', 'avif', 'woff', 'woff2', 'ttf', 'otf', 'eot', 'mp4', 'webm', 'mp3'].includes(kind)) { skipped.set(path.includes('/') ? `${path.slice(0, path.lastIndexOf('/'))}/*.${kind}` : path, 'A picture, font or film inside the prototype. Drop a screenshot on its own to have it looked at.'); continue; }
    if (secretFiles.test(path)) { skipped.set(path, 'May hold a password or key, so Unfold leaves it out.'); continue; }
    if (entry.bytes > materialLimits.pdf) { skipped.set(path, 'Too large to read.'); continue; }
    unpacked += entry.bytes;
    if (unpacked > materialLimits.unpacked) { skipped.set(path, 'The zip holds more than Unfold unpacks at once.'); continue; }
    const verdict = judged(path, contextFile(path) ? 'context' : 'prototype', entry.read());
    if ('file' in verdict) files.push(verdict.file);
    const why = 'file' in verdict ? verdict.note : verdict.why;
    if (why) skipped.set(path, why);
  }
  return { files, skipped: [...skipped].map(([path, why]) => ({ path, why })) };
}

/** A file name a person sent, as a path inside a Refinement: no leading slash, no way out, at most 300 characters. */
export function materialPath(name: string): string {
  return name.replace(/\\/g, '/').split('/').filter(step => step && step !== '.' && step !== '..').join('/').replace(/[\u0000-\u001f\u007f]/g, '').slice(-300);
}

/** What a loose file most likely is: a page or a picture of the prototype, or what was said and written about it. */
export const likelyOrigin = (name: string): MaterialOrigin => ['zip', 'html', 'htm', ...Object.keys(pictures)].includes(extension(name)) ? 'prototype' : 'context';

/** Turns one dropped file into what the model may read. A zip becomes its files, without what was installed, generated or may hold a key. */
export function unpackMaterial(name: string, origin: MaterialOrigin, content: Buffer): Unpacked {
  const path = materialPath(name);
  if (!path) return { files: [], skipped: [{ path: 'A file without a name', why: 'Give the file a name.' }] };
  if (extension(path) === 'zip') {
    try { return unzipped(content); } catch (error) { if (error instanceof ZipError) return { files: [], skipped: [{ path, why: error.message }] }; throw error; }
  }
  const verdict = judged(path, origin, content);
  return 'file' in verdict ? { files: [verdict.file], skipped: verdict.note ? [{ path, why: verdict.note }] : [] } : { files: [], skipped: [{ path, why: verdict.why }] };
}
