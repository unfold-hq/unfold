/** Something in a line that a person may read on a screen, or a number or day people agreed on. `name` is the key it stands under and `of` the thing it belongs to, each '' when the line does not say; a day is written as 2027-01-31. `agreed` tells a price or a limit from a number that only the code needs. */
export type Piece = { kind: 'text' | 'amount' | 'day'; name: string; of: string; value: string; agreed: boolean };
/** The pieces of one line in order, and the line without them: two lines with the same frame say something else in the same place. A `quiet` line is empty or a comment. */
export type ReadLine = { pieces: Piece[]; frame: string; quiet: boolean };
/** How a file holds what people read, or null when nothing in it is read by the people who use the product. */
export type TextSource = 'markup' | 'catalogue' | 'data' | 'code';

const extensions: Readonly<Record<TextSource, RegExp>> = {
  markup: /\.(html?|xhtml|vue|svelte|jsx|tsx|astro|twig|php|phtml|erb|hbs|handlebars|mustache|liquid|njk|ejs|jinja2?|j2|cshtml|razor|xml|xaml|mjml)$/i,
  catalogue: /\.(po|arb|properties|strings|resx|ftl|xliff|xlf)$/i,
  data: /\.(json5?|jsonc|ya?ml|toml|ini)$/i,
  code: /\.([cm]?[jt]s|py|rb|go|java|kts?|cs|fs|rs|dart|swift|scala|ex|exs|clj|lua|pl|groovy)$/i,
};
const catalogueFolder = /(^|[/_.-])(i18n|l10n|locales?|lang(uages?)?|translations?|messages|strings)([/_.-]|$)/i;
const machinePaths = /(^|\/)(package(-lock)?|composer|tsconfig[^/]*|renovate|\.[^/]+)\.(json5?|lock)$|(^|\/)(node_modules|vendor|dist|build|__snapshots__|fixtures?)\/|(^|\/)\.[^/]+\/|\.min\.\w+$|(^|\/)(docker-)?compose[^/]*\.ya?ml$|(^|\/)\.gitlab-ci[^/]*$|openapi|swagger|(^|\/)(pyproject|Cargo)\.toml$/i;

const phpTemplate = /\.blade\.php$|(^|\/)(views?|templates?|partials?|themes?)\//i;
const markupInDiff = /^[+ -]\s*<\/?[a-z][\w-]*[\s>/]|\?>/im;

/** How `path` holds what people read, by its name. A `.php` file is a page or a class, and what is seen of it in `diff` tells which. */
export function textSource(path: string, diff = ''): TextSource | null {
  if (machinePaths.test(path)) return null;
  const found = (Object.keys(extensions) as TextSource[]).find(source => extensions[source].test(path)) ?? null;
  if (/\.php$/i.test(path) && !phpTemplate.test(path) && !catalogueFolder.test(path) && !markupInDiff.test(diff)) return 'code';
  return found === 'data' && catalogueFolder.test(path) ? 'catalogue' : found;
}

const gap = '…';
const longestLine = 4_000;
const comment = /^\s*(\/\/|\/\*|\*|#(?!\{)|<!--|--\s|;|%%|\{#|\{\{--|"""|''')/;
const plumbing = /^\s*(import|export \* from|from|require|use|using|package|namespace|include|@\w+$)\b|\brequire(_once)?\(|\bfrom ['"]|\b(console|log|logger|logging|slog|Log|Timber)\.\w+\s*[({]/;
const holdsText = /(label|title|text|message|heading|caption|placeholder|summary|description|subtitle|hint|tooltip|name|subject|body|question|answer|button|error|warning|notice|intro|footer|header|msg)$/i;
const translates = /(\b(t|tr|gettext|ngettext|trans|translate|i18n|__|_e|_n|_x|_t|s__|n__)|[$_])\($/;
const attributes = /(?<![\w-])(:?)(alt|title|placeholder|label|aria-label|aria-description|content|summary|description|caption|heading|subtitle|message|text|tooltip|hint)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const templating = /\{\{.*?\}\}|\{%.*?%\}|<%.*?%>|<\?.*?\?>|\{!!.*?!!\}|\$\{[^}]*\}|#\{[^}]*\}|\{[^{}]*\}|%\{\w+\}|%(\d+\$)?[sd]|%\(\w+\)[sd]|\$[A-Za-z_]\w*/g;

const query = /^(SELECT|SHOW|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|SET|WITH|PRAGMA)\s/;
const words = (value: string) => value.split(/[\s…]+/).filter(word => /\p{L}{2,}|\d/u.test(word));
const machine = /^[^\s]*$|^(select|insert into|update|delete from|create|alter|drop|with)\b.*\b(from|into|set|table|values|as)\b|\s--?[a-z][\w.-]*(=|\s|$)|\bvar\(--|\(\?[:=!]|\\x|\b\d*\.?\d+m?s ease|^[.#[]|^\w+:\/\/|^[\w-]+\/[\w-]+(;|$)|^[<>{}()=&|]+|=>|\(\)|&&|\|\||^[\w-]+(\s[\w-]*[-:_][\w:-]*)+$/i;

const expression = /^[\w.:\\-]+\(.*[\d,'"…(].*\)$|^!\w+ \[|^--[a-z]|=~|\b(rgba?|hsla?|calc|clamp|url|cubic-bezier|(linear|radial|conic)-gradient)\(|\w->|\w::\w|\s[!=]==?\s|\s[<>]=\s|\w="|(^|\s)! ?[a-z]\w*$|^@\w+\s*[('"]|^\/\*|\*\/$/;
const declaration = /^\s*((final|abstract|readonly|export|default|public|sealed|static)\s+)*(class|interface|trait|enum)\s+[A-Z]\w*\s*(:\s*\w+\s*|((extends|implements)\s+[\w\\]+(\s*,\s*[\w\\]+)*\s*)*)$/;

const styled = /^(?:[\w[\]&>.-]+:)*!?-?(?:bg|text|font|[pm][xytblrse]?|w|h|min|max|size|gap|space|grid|col|row|flex|inline|items|justify|self|content|place|leading|tracking|border|rounded|shadow|ring|outline|divide|opacity|z|top|left|right|bottom|inset|overflow|object|cursor|select|pointer|animate|duration|ease|delay|transition|scale|rotate|translate|origin|fill|stroke|from|via|to|backdrop|whitespace|break|align|basis|grow|shrink|order|aspect|line|sr|d|btn|fas?|icon|badge|alert|card|nav|navbar|table|form|input|dark)-[\w./[\]%#(),…-]+$/;
const styledAlone = /^(?:[\w-]+:)*(?:flex|grid|block|inline|hidden|relative|absolute|fixed|sticky|static|container|row|col|card|btn|badge|rounded|border|shadow|ring|outline|transition|truncate|uppercase|lowercase|capitalize|italic|underline|antialiased|group|peer|grow|shrink|active|disabled|table|nav|…)$/;

/** Whether a value is a list of CSS classes: most of its words are ones that lay out a page, and none starts with a capital or ends a sentence. */
function stylesOnly(value: string): boolean {
  const parts = value.split(/\s+/);
  if (parts.some(part => /^\p{Lu}|\p{L}[.,;!?]$/u.test(part))) return false;
  const known = parts.filter(part => styled.test(part)).length;
  return known > 0 && (known + parts.filter(part => styledAlone.test(part)).length === parts.length || (known > 1 && known * 2 >= parts.length));
}

/** Whether a value reads like language: some words of it, or one word with a capital where a word on its own is likely to be shown. */
function readsAsText(value: string, shown: boolean): boolean {
  const plain = value.trim();
  if (!/\p{L}{2,}/u.test(plain) || plain.length > 2_000) return false;
  if (words(plain).length > 1) return !machine.test(plain) && !query.test(plain) && !expression.test(plain.replace(/<[^>]*>?/g, '')) && !stylesOnly(plain) && !/^[a-z\d-]+(\s[a-z\d]+-[a-z\d-]+)+$/.test(plain);
  return shown && /^\P{L}*\p{Lu}[\p{Ll}'’-]+\P{L}*$/u.test(plain);
}

const tidy = (value: string) => value.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&euro;/g, '€').replace(/&quot;/g, '"').replace(/&#39;|&apos;|\\'/g, "'").replace(/\\"/g, '"').replace(/\\[nt]/g, ' ').replace(/^[A-Z]\w+\|/, '').replace(/\s+/g, ' ').trim();
const text = (value: string, name: string, shown: boolean): Piece[] => {
  const plain = tidy(value);
  return readsAsText(plain, shown) ? [{ kind: 'text', name, of: '', value: plain, agreed: true }] : [];
};

type Literal = { value: string; start: number; end: number; inner: string[] };

/** The quoted strings of a line of code, with every `${…}` in a template string left out and returned on its own. */
function literals(line: string): Literal[] {
  const found: Literal[] = [];
  for (let at = 0; at < line.length; at += 1) {
    const quote = line[at];
    if (line.startsWith('//', at) && line[at - 1] !== ':') break;
    if (!`'"\``.includes(quote) || (quote === "'" && /[\p{L}\d]/u.test(line[at - 1] ?? ''))) continue;
    const start = at;
    const inner: string[] = [];
    let value = '';
    for (at += 1; at < line.length && line[at] !== quote; at += 1) {
      if (line[at] === '\\') { value += line.slice(at, at + 2); at += 1; continue; }
      if (quote === '`' && line.startsWith('${', at)) {
        let depth = 0;
        const from = at + 2;
        for (; at < line.length; at += 1) { if (line[at] === '{') depth += 1; else if (line[at] === '}' && --depth === 0) break; }
        inner.push(line.slice(from, at)); value += gap; continue;
      }
      value += line[at];
    }
    if (at < line.length || quote === '`') found.push({ value, start, end: Math.min(at + 1, line.length), inner });
  }
  return found;
}

const keyBefore = (before: string) => /(?:^|[\s{(,;[$.<])['"]?([A-Za-z_][\w-]*)['"]?\]?\s*(?:=>|:=|[:=])\s*$/.exec(before)?.[1] ?? '';

function inCode(line: string): Piece[] {
  if (plumbing.test(line)) return [];
  return literals(line).flatMap(({ value, start, end, inner }) => {
    const before = line.slice(0, start);
    const name = keyBefore(before);
    if (/^\s*:/.test(line.slice(end)) && !/\?/.test(before)) return [];
    if (/class(name|list)?$/i.test(name) || /class(Name|List)\b[^,;]*$/.test(before)) return inner.flatMap(inCode);
    if (/\w\((['"])[^'"]+\1/.test(value)) return inCode(value);
    const said = value.replace(templating, gap);
    const own = /<\/?[a-z][^>]*>?/i.test(value) ? inMarkup(value) : text(said, name, holdsText.test(name) || translates.test(before));
    return [...own, ...inner.flatMap(inCode)];
  });
}

const arrow = '\u0001';

function inMarkup(line: string): Piece[] {
  const spoken = [...line.matchAll(attributes)].flatMap(([, bound, , double, single]) => bound || /\w\(['"]/.test(double ?? single) ? inCode(double ?? single) : text((double ?? single).replace(templating, gap), '', true));
  const bare = line.replace(/[-=]>/g, arrow).replace(templating, gap).replace(/<[^>]*>/g, '\0').replace(/<[^>]*$/, '\0').replace(/^[^<\0]*="[^\0]*>/, '\0').replaceAll(arrow, '->');
  const name = /<\w+ name="([\w.-]+)"/.exec(line)?.[1] ?? '';
  return [...spoken, ...bare.split('\0').flatMap(part => text(part, name, true))];
}

const looksLikeCode = /[;{}=]|=>|\w\(|,\s*$|\s\/\/\s|^\s*[@$'"`?:]|^\s*(if|for|else|return|const|let|var|function|public|private)\b/;
const brings = /^\s*(import|export)\b.*(['"])[^'"]+\2\s*;?\s*$/;
const control = /^\s*(@\w+|if|elseif|for|foreach|while|switch)\s*\([^<]*$/;
function inTemplate(line: string): Piece[] {
  if (declaration.test(line) || brings.test(line)) return [];
  if (!control.test(line) && (/<\/?[a-z!]/i.test(line) || /(?<![\s=-])>(?!=)|^\s*\/?>/.test(line))) {
    const quoted = plumbing.test(line) ? [] : [...line.matchAll(/\{\{(.*?)\}\}|\{([^{}]*)\}|<\?(.*?)\?>|<%(.*?)%>/g)].flatMap(([, ...parts]) => inCode(parts.find(part => part !== undefined) ?? ''));
    return [...inMarkup(line), ...quoted];
  }
  return looksLikeCode.test(line.replace(templating, gap)) ? inCode(line) : text(line.replace(templating, gap), '', true);
}

const gettextHeader = /^"[A-Z][\w-]+: .*\\n"$/;
const inGettext = (line: string): Piece[] => { const said = /^(?:msgstr(?:\[\d\])?\s*)?"(.*)"\s*$/.exec(line)?.[1]; return said && !gettextHeader.test(line) ? text(said.replace(templating, gap), '', true) : []; };

function inCatalogue(line: string, shown: boolean): Piece[] {
  if (/^(msg|"|#)/.test(line)) return inGettext(line);
  if (/^\s*</.test(line)) return inMarkup(line);
  const entry = /^\s*(?:-\s+)?(?:"([^"]*)"|'([^']*)'|([\w.$ -]+?))\s*[:=]\s+?(.+?)[,;]?\s*$/.exec(line) ?? /^\s*(?:-\s+)?()()()(.+?),?\s*$/.exec(line) ?? [];
  const key = entry[1] ?? entry[2] ?? entry[3] ?? '';
  const value = (entry[4] ?? '').replace(/^(["'])(.*)\1$/, '$2');
  return /[[{|>]$/.test(value) ? [] : text(value, key, shown || holdsText.test(key));
}

const measures = /(width|height|size|margin|padding|top|left|right|bottom|x|y|z|timeout|delay|duration|interval|port|index|version|code|status|line|column|depth|opacity|weight|order|id|seed|length|count|level|row|col|offset|radius|scale)$/i;
const agreed = /(price\w*|amount|total|cost|fee|vat\w*|btw\w*|tax|discount|korting|percent\w*|rate|shipping|minimum|maximum|min|max|limit|threshold|budget|prijs\w*|bedrag|days|dagen|\w*(?<!per)cents?|euros?|quantity|stock)$/i;
const named = /(?:^|[\s{(,;$@'"[<])(?:\w+\.)*([A-Za-z_][\w-]*)['"]?\]?\s*(?:=>|:=|[:=])\s*(-?\d[\d_]*(?:\.\d+)?)(?![\w.:-])/g;
const whose = [/\b(?:name|title|label)['"]?\s*(?:=>|[:=])\s*(['"`])(.*?)\1/, /\b(?:code|sku|slug|key|id)['"]?\s*(?:=>|[:=])\s*(['"`])(.*?)\1/];
const holder = /(?:^|[\s{(,;$@'"[])([A-Za-z_][\w-]*)['"]?\]?\s*(?:=>|:=|[:=])\s*[{[(]/g;

/** The thing a line of data is about: the name or code it carries, or '' when it has none. */
export const ownerIn = (line: string): string => whose.map(pattern => pattern.exec(line)?.[2] ?? '').find(Boolean) ?? '';

/** The numbers of a line that have a name, without the ones that measure a screen or a machine. `money` says that every number in this file is about money. */
function amounts(line: string, source: TextSource, money: boolean): Piece[] {
  const owner = ownerIn(line);
  const holders = [...line.matchAll(holder)];
  return [...line.matchAll(named)].flatMap(({ 0: found, 1: name, 2: value, index }) => {
    if (/\s:\s/.test(found) && line.lastIndexOf('?', index) >= 0) return [];
    const inside = holders.filter(entry => entry.index < index).at(-1)?.[1] ?? '';
    const counts = agreed.test(name) || agreed.test(inside) || money;
    if (/\.\d{5}/.test(value) || measures.test(name) || (source === 'data' && !counts)) return [];
    return [{ kind: 'amount' as const, name: agreed.test(name) || !agreed.test(inside) ? name : inside, of: agreed.test(name) || !agreed.test(inside) ? owner || inside : name, value: value.replaceAll('_', ''), agreed: counts }];
  });
}

const iso = (year: string, month: number, day: string) => `${year}-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`;
const dayForms: readonly { pattern: RegExp; read(parts: string[]): string }[] = [
  { pattern: /new Date\(\s*(\d{4}),\s*(\d{1,2}),\s*(\d{1,2})/g, read: ([year, month, day]) => iso(year, Number(month) + 1, day) },
  { pattern: /Date\.UTC\(\s*(\d{4}),\s*(\d{1,2}),\s*(\d{1,2})/g, read: ([year, month, day]) => iso(year, Number(month) + 1, day) },
  { pattern: /\b(?:date|datetime|LocalDate\.of|DateOnly|time\.Date|Date\.new|create|createFromDate)\(\s*(\d{4}),\s*(\d{1,2}),\s*(\d{1,2})/g, read: ([year, month, day]) => iso(year, Number(month), day) },
  { pattern: /['"`](\d{4})-(\d{2})-(\d{2})(?:[T ][\d:.]+(?:Z|[+-]\d\d:?\d\d)?)?['"`]/g, read: ([year, month, day]) => iso(year, Number(month), day) },
];

/** The days a line names, also where a language counts the months from nought. */
function days(line: string): Piece[] {
  const holders = [...line.matchAll(holder)];
  return dayForms.flatMap(({ pattern, read }) => [...line.matchAll(pattern)].map(match => ({
    kind: 'day' as const, name: /([A-Za-z_][\w-]*)['"]?\s*(?:=>|:=|[:=])[^,:=]*$/.exec(line.slice(0, match.index))?.[1] ?? '', of: ownerIn(line) || holders.filter(entry => entry.index < match.index).at(-1)?.[1] || '', value: read(match.slice(1)), agreed: true,
  })));
}

const texts: Readonly<Record<TextSource, (line: string) => Piece[]>> = {
  markup: inTemplate,
  catalogue: line => inCatalogue(line, true),
  data: line => inCatalogue(line, false),
  code: line => /^\s*\|/.test(line) ? [] : /^\s*<\/?[a-z]/i.test(line) ? inMarkup(line) : inCode(line),
};
const countsIn = (line: string, source: TextSource) => source === 'code' || source === 'data' || (source === 'markup' && !/<\w/.test(line));

/** What people read in one line of a file and the numbers and days they agreed on, comments and log lines left out. */
export function readLine(line: string, source: TextSource, money = false): ReadLine {
  const quiet = !line.trim() || comment.test(line);
  const pieces = quiet || line.length > longestLine ? [] : [...texts[source](line), ...(countsIn(line, source) ? [...amounts(line, source, money), ...days(line)] : [])];
  const frame = pieces.reduce((rest, piece) => piece.kind === 'text' ? rest.replace(piece.value, '\0') : rest, tidy(line)).replace(/\d[\d_.]*/g, '\0');
  return { pieces, frame, quiet };
}
