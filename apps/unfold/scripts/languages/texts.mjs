import { parseAst } from 'rolldown/parseAst';

const spokenAttributes = new Set(['title', 'aria-label', 'aria-description', 'aria-roledescription', 'aria-valuetext', 'placeholder', 'alt', 'label', 'data-tip', 'data-label', 'data-empty']);
const inlineTags = new Set(['a', 'abbr', 'b', 'br', 'code', 'em', 'i', 'kbd', 'mark', 'q', 's', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'wbr']);
const pictures = new Set(['icon', 'glyph', 'mark', 'spinner', 'brandMark']);

const spokenKeys = /^(?:label|title|text|hint|help|description|means|meta|note|said|say|says|heading|headline|legend|placeholder|sub|subtitle|detail|message|summary|empty|reason|badge|body|caption|question|answer|why|what|lead|extra|words|button|goal|result|about|tip|ariaLabel|counted|one|many|short|long|done|next|fact|line|sentence|lede|none|failed|loading|toast|prompt|confirm|unit|all|over|error|success|verb|did|doing|base)$|(?:Label|Title|Text|Hint|Words|Note|Message|Heading|Html|Description|Help|Detail)$/;
const silentKeys = /^(?:id|key|action|icon|tone|variant|size|href|class|className|type|kind|data|look|name|value|align|gap|look|width|role|mode|status|state|method|headers|path|url|route|trigger|event|selector|glyph|color|colour|theme|filter|sort|scope|autocomplete|pattern|inputmode|form|look|target|rel|tag|topic|flag|setting|field|code|language|locale|area|level|view|surface|channel|placement|position|mark|provider|harness|model|family|weight|style|minimumFractionDigits|hourCycle|numeric|dateStyle|timeStyle|day|month|year|hour|minute|second|weekday|notation|currency|credentials|cache|behavior|block|inline|display|requires|flow|step|source|shape|format)$|(?:Id|Action|Icon|Tone|Class|Name|Key|Kind|Url|Path|Href|Event|Selector)$/;
/** What a table of words is called in this code: `const stateWords = { done: 'done' }`. Everything in it is a text, also a single word. */
const wordTables = /^(?:words|labels|names|nouns|titles)$|(?:Words|Labels|Names|Nouns|Titles)$/;
const namingKeys = new Set(['name', 'value']);
/** Types of TypeScript hold no text; the three that carry a value do. */
const typesOnly = /^TS(?!AsExpression|SatisfiesExpression|NonNullExpression)/;
const isLogged = callee => callee.type === 'MemberExpression' && callee.object.name === 'console';
const silentCalls = new Set(['api', 'fetch', 'querySelector', 'querySelectorAll', 'closest', 'matches', 'getElementById', 'addEventListener', 'removeEventListener', 'createElement', 'createElementNS', 'getAttribute', 'hasAttribute', 'removeAttribute', 'toggleAttribute', 'setProperty', 'getPropertyValue', 'includes', 'startsWith', 'endsWith', 'indexOf', 'lastIndexOf', 'split', 'match', 'matchAll', 'test', 'track', 'getItem', 'setItem', 'removeItem', 'has', 'get', 'delete', 'dispatchEvent', 'icon', 'buildHash', 'add', 'toggle', 'remove', 'contains', 'padStart', 'padEnd', 'localeCompare', 'postMessage', 'matchMedia', 'getContext', 'supports', 'hasOwn', 'charAt', 'getElementsByTagName', 'getElementsByClassName', 'insertAdjacentHTML', 'requestIdleCallback', 'open', 'emit', 'on', 'off']);
const silentMethods = new Set(['add', 'delete', 'get', 'has', 'match', 'off', 'on', 'open', 'remove', 'test', 'toggle']);
const silentClasses = new Set(['Set', 'RegExp', 'URL', 'URLSearchParams', 'Event', 'CustomEvent', 'Blob', 'BroadcastChannel', 'EventSource', 'WebSocket', 'Worker', 'IntersectionObserver', 'NumberFormat', 'DateTimeFormat', 'RelativeTimeFormat', 'PluralRules', 'Collator', 'ListFormat', 'KeyboardEvent', 'Notification', 'File', 'FormData']);

const spokenCalls = new Set(['notify', 'announce', 'listed', 'keySequence']);
const passingCalls = new Set(['escape', 'html', 'capital', 'sentenceCase', 'lower', 'trim', 'filter', 'freeze', 'concat', 'flat']);
const spokenTargets = new Set(['textContent', 'title', 'innerHTML', 'placeholder', 'ariaLabel', 'innerText']);
const silentTargets = new Set(['className', 'id', 'type', 'href', 'src', 'name', 'hash', 'cssText']);
const carrying = new Set(['SpreadElement', 'ParenthesizedExpression', 'ChainExpression', 'AwaitExpression', 'ObjectExpression', 'SequenceExpression']);

const words = text => text.match(/[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ’']*/g) ?? [];
const hasLetters = text => /[A-Za-z]{2,}/.test(text.replace(/&[a-z]+;/g, ''));

/** Whether a string that stands somewhere unknown reads as words for a person instead of an id, a class or an address. */
export function reads(text) {
  const said = text.trim();
  if (!hasLetters(said)) return false;
  if (/^[a-z0-9]+(?:-[a-z0-9{}#]+)+$|^[\w.+-]+\/[\w.+*-]+$|^https?:|^[#./@][\w-]|^--|^\$?\{|^[\w-]+=|^[A-Z0-9_]+$|^\w+[.:]\w+$|[{};]\s*$|^[a-z]+[A-Z]\w*$|^[\w-]+\.[\w-]+$/.test(said)) return false;
  if (/^[A-Z][a-z’']+(?:[ -][A-Za-z’']+)*[.!?…:]?$/.test(said)) return true;
  const parts = words(said);
  if (parts.length < 2) return false;
  return /[a-z]{2,} [a-z(“"'{]/i.test(said) && !/[{}]|=>|\bvar\(|:\s*\d+px|^\s*[.#[]/.test(said);
}

/** Whether a string with values in it, each written as `x`, reads as words around those values: `x held`, `, x failed`, `Rule: x`. */
const isPhrase = text => /[a-z]{2,}/i.test(text.replace(/(?<![a-z])x(?![a-z])/gi, '')) && /\S\s\S|^[A-Z].*[.!?]x$/.test(text) && !/[[\]{}=<>#$\\/_*]|--|\.\w+ |;$/.test(text);

/** Whether a run without words of its own puts a chosen word beside a value, as in `{due|Due} {date}`: the word needs its place in the sentence. `pieces` holds the text and the holes of the run. */
function joinsChoice(pieces) {
  const holes = pieces.filter(piece => piece.hole).map(piece => alternatives(piece.hole));
  return pieces.some(piece => piece.text === ' ') && holes.includes(null) && holes.some(choice => choice?.some(leaf => /[a-z]{2}/i.test(spokenOf(leaf)) && !/[<-]/.test(spokenOf(leaf))));
}

/** Whether a string that stands where an id or a setting belongs is a sentence all the same: `{ action: 'Try it again.' }`. */
const isSentence = text => /^[A-Z][a-z’']*[ ,].*[a-z]|[a-z] .*[a-z][.!?…]$/s.test(text.trim()) && reads(text);

/** Small words that join or count the words around them, which no id or setting is made of: `.join(' and ')`, `one ? 'is' : 'are'`. */
const isSmallWord = text => /^(?: (?:and|or|with|in|other) ?|(?:and|or|with|other|more|both|all|inside) |is|are|was|were|it|them|they|your|you|their|its|others|less|an)$/.test(text);

const calleeName = callee => callee?.type === 'Identifier' ? callee.name : callee?.type === 'MemberExpression' && !callee.computed ? callee.property.name : '';
const keyName = property => property.computed ? '' : property.key.type === 'Identifier' ? property.key.name : String(property.key.value ?? '');
const isString = node => node?.type === 'Literal' && typeof node.value === 'string';

/** The plain strings a hole chooses between, or null when it can hold anything else. */
function alternatives(node) {
  if (node.type === 'ParenthesizedExpression') return alternatives(node.expression);
  if (isString(node)) return [node];
  if (node.type === 'TemplateLiteral' && !node.expressions.length) return [node];
  if (node.type !== 'ConditionalExpression') return null;
  const sides = [alternatives(node.consequent), alternatives(node.alternate)];
  return sides.every(Boolean) ? sides.flat() : null;
}
const spokenOf = node => node.type === 'Literal' ? node.value : node.quasis[0].value.cooked;

function holeName(node) {
  switch (node?.type) {
    case 'Identifier': return node.name;
    case 'MemberExpression': return node.computed ? holeName(node.object) : node.property.name;
    case 'ChainExpression': case 'ParenthesizedExpression': return holeName(node.expression);
    case 'AwaitExpression': case 'UnaryExpression': return holeName(node.argument);
    case 'CallExpression': {
      const name = calleeName(node.callee);
      if (name === 'plural') { const one = node.arguments[1]; return one && isString(one) ? spokenOf(node.arguments[2] && isString(node.arguments[2]) ? node.arguments[2] : { type: 'Literal', value: `${one.value}s` }).replace(/[^\w ]/g, '') : 'counted'; }
      if (['trim', 'toLowerCase', 'toUpperCase', 'toString', 'slice', 'join', 'map', 'filter', 'at'].includes(name)) return holeName(node.callee.object);
      const inner = node.arguments[0] ? holeName(node.arguments[0]) : '';
      return inner || name;
    }
    case 'LogicalExpression': case 'BinaryExpression': return holeName(node.left) || holeName(node.right);
    case 'ConditionalExpression': return holeName(node.consequent) || holeName(node.alternate) || holeName(node.test);
    case 'TemplateLiteral': return node.expressions.length ? holeName(node.expressions[0]) : '';
    case 'ArrayExpression': return node.elements.length ? holeName(node.elements[0]) : '';
    default: return '';
  }
}

const isPicture = node => node?.type === 'CallExpression' && pictures.has(calleeName(node.callee));

/**
 * Cuts markup into the runs of words a person reads and everything between them. `parts` alternates text and holes; each run
 * holds pieces: text, holes and the inline tags inside the sentence.
 */
function cut(parts, begin = 'text') {
  const tokens = [];
  let place = begin, attribute = '', quote = '', tag = [], value = [];
  const push = (kind, extra) => tokens.push({ kind, ...extra });
  const endTag = () => {
    const written = tag.map(piece => piece.text ?? '').join('');
    const name = /^<\/?([a-zA-Z][\w-]*)/.exec(written)?.[1]?.toLowerCase() ?? '';
    push('tag', { name, closes: written.startsWith('</'), pieces: tag }); tag = []; place = 'text';
  };
  for (const part of parts) {
    if (part.hole) {
      if (place === 'text') push('hole', { hole: part.hole });
      else if (place === 'value') value.push({ hole: part.hole });
      else tag.push({ hole: part.hole, place: 'tag' });
      continue;
    }
    let rest = part.text;
    while (rest) {
      if (place === 'text') {
        const open = /<(?=[a-zA-Z/!]|$)/.exec(rest);
        if (!open) { push('text', { text: rest }); rest = ''; }
        else { if (open.index) push('text', { text: rest.slice(0, open.index) }); rest = rest.slice(open.index); place = 'tag'; tag = []; }
      } else if (place === 'tag') {
        const stop = /=(["'])|>/.exec(rest);
        if (!stop) { tag.push({ text: rest }); rest = ''; }
        else if (stop[0] === '>') { tag.push({ text: rest.slice(0, stop.index + 1) }); rest = rest.slice(stop.index + 1); endTag(); }
        else { const before = rest.slice(0, stop.index); attribute = /([\w:-]+)$/.exec(before)?.[1]?.toLowerCase() ?? ''; quote = stop[1]; tag.push({ text: rest.slice(0, stop.index + 2) }); rest = rest.slice(stop.index + 2); value = []; place = 'value'; }
      } else {
        const stop = rest.indexOf(quote);
        if (stop < 0) { value.push({ text: rest }); rest = ''; }
        else { if (stop) value.push({ text: rest.slice(0, stop) }); tag.push({ attribute, value }); value = []; tag.push({ text: quote }); rest = rest.slice(stop + 1); place = 'tag'; }
      }
    }
  }
  if (value.length) tag.push({ attribute, value });
  if (tag.length) push('tag', { name: '', closes: false, pieces: tag, open: true });
  return tokens;
}

/** Groups tokens into runs. A run is a sentence with its inline tags; a block tag, or an inline tag that never closes here, ends it. */
function runs(tokens) {
  const partner = new Map();
  const standing = [];
  tokens.forEach((token, at) => {
    if (token.kind !== 'tag') return;
    if (!inlineTags.has(token.name)) { standing.length = 0; return; }
    if (token.name === 'br' || token.name === 'wbr') { partner.set(at, at); return; }
    if (!token.closes) standing.push(at);
    else if (standing.length && tokens[standing.at(-1)].name === token.name) { const from = standing.pop(); partner.set(from, at); partner.set(at, from); }
  });
  const found = [];
  const group = (from, to) => {
    let run = [];
    const close = () => {
      if (!run.length) return;
      const depthless = [];
      for (let at = run[0]; at <= run.at(-1); at++) { depthless.push(at); if (tokens[at].kind === 'tag' && partner.get(at) > at) at = partner.get(at); }
      const bare = depthless.some(at => tokens[at].kind === 'text' && hasLetters(tokens[at].text));
      if (bare) found.push([run[0], run.at(-1)]);
      else for (const at of depthless) {
        if (tokens[at].kind === 'hole') found.push([at, at]);
        else if (tokens[at].kind === 'tag' && partner.get(at) > at) group(at + 1, partner.get(at) - 1);
      }
      run = [];
    };
    for (let at = from; at <= to; at++) {
      const token = tokens[at];
      if (token.kind === 'tag' && !partner.has(at)) { close(); continue; }
      run.push(at);
    }
    close();
  };
  group(0, tokens.length - 1);
  return found;
}

const oneLine = text => text.replace(/\s+/g, ' ');
const inTemplate = text => text.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
const marks = /\{([^{}]+)\}|<(\/?)([a-z]+)>/g;
const wordsOnly = key => key.replace(marks, ' ');
const isChoice = name => name.includes('|');

/** Reads a translation into words, holes and inline tags, in the order the other language wants them. */
export function pieces(said) {
  const list = [];
  let from = 0;
  for (const found of said.matchAll(marks)) {
    if (found.index > from) list.push({ text: said.slice(from, found.index) });
    list.push(found[1] !== undefined ? { hole: found[1] } : { tag: found[3], closes: found[2] === '/' });
    from = found.index + found[0].length;
  }
  if (from < said.length) list.push({ text: said.slice(from) });
  return list;
}

/**
 * Pairs what a translation names with what the sentence holds. Throws when it names something the sentence does not have or
 * leaves a value out. A choice may be made again further on, `Beslis of {het|ze} nu mee {doet|doen}`, and may be left out.
 */
export function paired(key, said, held) {
  const left = [...held];
  const again = words => held.findLast(each => each.choice?.length === words);
  const take = fits => { const at = left.findIndex(fits); return at < 0 ? null : left.splice(at, 1)[0]; };
  const list = pieces(said).map(piece => {
    if (piece.text !== undefined) return piece;
    const mate = piece.tag ? take(each => each.tag?.name === piece.tag && each.tag.closes === piece.closes)
      : isChoice(piece.hole) ? take(each => each.choice?.length === piece.hole.split('|').length) ?? again(piece.hole.split('|').length)
        : take(each => each.name === piece.hole);
    if (!mate && !piece.tag && key.includes(`{${piece.hole}}`) && !held.some(each => each.name === piece.hole)) return { text: `{${piece.hole}}` };
    if (!mate) throw new Error(`"${said}" names ${piece.tag ? `<${piece.tag}>` : `{${piece.hole}}`}, which "${key}" does not hold`);
    return { ...piece, mate };
  });
  const lost = left.filter(each => !each.choice);
  if (lost.length) throw new Error(`"${said}" leaves out ${lost.map(each => each.tag ? `<${each.tag.name}>` : `{${each.name}}`).join(', ')} of "${key}"`);
  return list;
}

/**
 * Reads every text for a person in the module `source` and writes the module again in other words.
 *
 * `say(key, text)` answers with the words of the other language, or with undefined to leave a text as it is. A key is the
 * sentence as a person reads it, with a name for each value in it: `{name} works on it`. A hole that chooses between words
 * shows them all, `{is|are}`, and a counted noun is `task|tasks`. `compared` lists the strings the module compares values
 * with: code that compares with a text for a person breaks as soon as that text is in another language. `lang` is `ts` for a
 * module of the server, which is read but never written again.
 */
export function rewriteTexts(source, say = () => undefined, lang = 'js') {
  const texts = [];
  const compared = [];
  const edits = [];
  const lineAt = offset => source.slice(0, offset).split('\n').length;

  const asked = (node, key, kind, sure, held) => {
    const text = { key, kind, sure, line: lineAt(node.start) };
    texts.push(text);
    const said = say(key, text);
    if (typeof said !== 'string') return undefined;
    if (kind === 'attribute' && /["<>]/.test(wordsOnly(said))) throw new Error(`"${said}" stands in an attribute and cannot hold ", < or >`);
    if (kind === 'plural') return said;
    return paired(key, said, held);
  };

  const render = (start, end) => {
    const inside = edits.filter(edit => edit.start >= start && edit.end <= end && !edit.open).reverse().sort((a, b) => a.start - b.start || b.end - a.end);
    let written = '', from = start;
    for (const edit of inside) {
      if (edit.start < from) continue;
      edit.open = true;
      written += source.slice(from, edit.start) + edit.write();
      edit.open = false;
      from = edit.end;
    }
    return written + source.slice(from, end);
  };
  const hole = node => `\${${render(node.start, node.end)}}`;

  /** Writes a hole that chooses between words again with the words of the translation, in the same order. */
  const chosen = (node, words) => {
    if (node.type === 'ParenthesizedExpression') return chosen(node.expression, words);
    return node.type === 'ConditionalExpression' ? `(${render(node.test.start, node.test.end)} ? ${chosen(node.consequent, words)} : ${chosen(node.alternate, words)})` : JSON.stringify(words.shift());
  };

  /** Finds the sentence in a run of text, holes and inline tags: pictures and blanks at its edges stay outside. */
  const sentence = (list, blank) => {
    const edge = piece => piece.hole ? isPicture(piece.hole) : piece.text !== undefined && !hasLetters(piece.text) && !/[\d([“"]/.test(piece.text);
    let from = 0, to = list.length - 1;
    while (from <= to && edge(list[from])) from++;
    while (to >= from && edge(list[to]) && !/[.!?…)]/.test(list[to].text ?? '')) to--;
    if (from > to) return null;
    const seen = new Map(), held = [], written = [];
    for (const piece of list.slice(from, to + 1)) {
      if (piece.text !== undefined) { written.push(blank(piece.text)); continue; }
      if (piece.tag) { written.push(`<${piece.tag.closes ? '/' : ''}${piece.tag.name}>`); held.push({ tag: piece.tag }); continue; }
      const choice = alternatives(piece.hole);
      const base = choice ? choice.map(spokenOf).join('|') : holeName(piece.hole) || 'value';
      const count = (seen.get(base) ?? 0) + 1;
      seen.set(base, count);
      const name = count === 1 ? base : `${base}#${count}`;
      written.push(`{${name}}`);
      held.push({ name, node: piece.hole, choice });
    }
    const whole = written.join('');
    const key = whole.trim();
    return hasLetters(wordsOnly(key)) || joinsChoice(list) ? { key, held, from, to, lead: /^\s*/.exec(whole)[0], trail: /\s*$/.exec(whole)[0] } : null;
  };

  const serialTag = token => token.pieces.map(piece => piece.text !== undefined ? inTemplate(piece.text) : piece.hole ? hole(piece.hole) : piece.write()).join('');
  const serial = piece => piece.text !== undefined ? inTemplate(piece.text) : piece.hole ? hole(piece.hole) : serialTag(piece.tag);

  /** Asks for the words of one run and answers with a function that writes the run, in the other language when there are words. */
  const spoken = (node, list, kind, sure, settled) => {
    const found = sentence(list, kind === 'text' ? text => text : oneLine);
    const said = found && asked(node, found.key, kind, sure, found.held);
    if (found) for (const { node: chosen, choice } of found.held) if (choice) settled.add(chosen);
    if (!said) return { found, said, write: () => list.map(serial).join('') };
    const write = () => [
      ...list.slice(0, found.from).map(serial), found.lead,
      ...said.map(piece => piece.text !== undefined ? inTemplate(piece.text) : piece.tag ? serialTag(piece.mate.tag) : piece.mate.choice ? `\${${chosen(piece.mate.node, piece.hole.split('|'))}}` : hole(piece.mate.node)),
      found.trail, ...list.slice(found.to + 1).map(serial),
    ].join('');
    return { found, said, write };
  };

  const visitHoles = (list, position, settled) => { for (const piece of list) if (piece.hole && !settled.has(piece.hole)) visit(piece.hole, position); };

  const template = (node, parts, position, begin) => {
    const settled = new Set();
    const bare = parts.map(part => part.text ?? ' ').join('');
    const markup = begin === 'tag' || /<[a-zA-Z/!]|<$/.test(parts.map(part => part.text ?? '\0').join('').replace(/<\0/g, '<x'));
    const write = lines => edits.push({ start: node.start, end: node.end, write: () => `\`${lines.map(line => line()).join('')}\`` });
    if (!markup) {
      const flat = parts.map(part => part.hole ? 'x' : part.text).join('');
      const line = flat.replace(/^x /, 'X ');
      const isSaid = position !== 'silent' && joinsChoice(parts) || hasLetters(bare) && (position === 'spoken' || position === 'words' || position === 'open' && (reads(line) || isSmallWord(flat) || isPhrase(flat)) || position === 'named' && (/^[A-Z]/.test(line) && reads(line) || flat !== bare && isPhrase(flat)) || position === 'quiet' && isSentence(line));
      if (!isSaid) { visitHoles(parts, position, settled); return; }
      const run = spoken(node, parts, 'text', position === 'spoken' || position === 'words', settled);
      visitHoles(parts, run.found ? 'spoken' : position, settled);
      if (run.said) write([run.write]);
      return;
    }
    const tokens = cut(parts, begin === 'tag' ? 'tag' : 'text');
    const inRun = new Map();
    let changed = false;
    if (position !== 'silent') for (const [from, to] of runs(tokens)) {
      const list = tokens.slice(from, to + 1).map(token => token.kind === 'tag' ? { tag: token } : token.kind === 'hole' ? { hole: token.hole } : { text: token.text });
      const run = spoken(node, list, 'markup', true, settled);
      changed ||= Boolean(run.said);
      visitHoles(list, 'spoken', settled);
      list.forEach(piece => piece.hole && settled.add(piece.hole));
      inRun.set(from, { to, write: run.write });
    }
    for (const token of tokens) {
      if (token.kind === 'hole' && !settled.has(token.hole)) visit(token.hole, position === 'silent' ? 'silent' : 'spoken');
      if (token.kind !== 'tag') continue;
      for (const piece of token.pieces) {
        if (piece.hole) visit(piece.hole, 'tag');
        if (!piece.value) continue;
        const isSpoken = spokenAttributes.has(piece.attribute);
        piece.write = () => piece.value.map(serial).join('');
        if (isSpoken && piece.value.some(part => part.text !== undefined && hasLetters(part.text))) {
          const run = spoken(node, piece.value, 'attribute', true, settled);
          changed ||= Boolean(run.said);
          piece.write = run.write;
        }
        visitHoles(piece.value, isSpoken ? 'spoken' : 'silent', settled);
      }
    }
    if (!changed) return;
    const lines = [];
    for (let at = 0; at < tokens.length; at++) {
      const run = inRun.get(at);
      if (run) { lines.push(run.write); at = run.to; continue; }
      const token = tokens[at];
      lines.push(() => serial(token.kind === 'tag' ? { tag: token } : token));
    }
    write(lines);
  };

  const counted = node => {
    const [, one, many] = node.arguments;
    const singles = one && alternatives(one);
    const several = many && alternatives(many);
    if (!singles || many && several?.length !== singles.length) { visit(one, 'open'); visit(many, 'open'); return; }
    const forms = singles.map((leaf, at) => { const single = spokenOf(leaf); return [single, several ? spokenOf(several[at]) : `${single}s`]; });
    const said = forms.map((pair, at) => hasLetters(pair[0]) ? asked(singles[at], pair.join('|'), 'plural', true) : undefined);
    if (!said.some(Boolean)) return;
    singles.forEach((leaf, at) => {
      const pair = said[at]?.split('|') ?? forms[at];
      if (pair.length !== 2) throw new Error(`"${said[at]}" needs one word for one and one for several, as in taak|taken`);
      edits.push({ start: leaf.start, end: leaf.end, write: () => JSON.stringify(pair) });
    });
    edits.push({ start: one.start, end: (many ?? one).end, write: () => `...(${render(one.start, one.end)})` });
  };

  const children = node => Object.entries(node).flatMap(([name, value]) => name === 'start' || name === 'end' ? [] : Array.isArray(value) ? value.filter(each => typeof each?.type === 'string') : typeof value?.type === 'string' ? [value] : []);

  function visit(node, position) {
    if (!node || typesOnly.test(node.type)) return;
    const each = (list, where) => list.forEach(item => visit(item, where));
    switch (node.type) {
      case 'ImportDeclaration': case 'ExportAllDeclaration': case 'ImportExpression': return;
      case 'ExportNamedDeclaration': visit(node.declaration, position); return;
      case 'Literal': if (typeof node.value === 'string') template(node, node.value ? [{ text: node.value }] : [], position === 'tag' ? 'open' : position, position); return;
      case 'TemplateLiteral': template(node, node.quasis.flatMap((quasi, at) => [...(quasi.value.cooked ? [{ text: quasi.value.cooked }] : []), ...(node.expressions[at] ? [{ hole: node.expressions[at] }] : [])]), position === 'tag' ? 'open' : position, position); return;
      case 'TaggedTemplateExpression': visit(node.tag, 'open'); each(node.quasi.expressions, 'silent'); return;
      case 'BinaryExpression':
        if (/^[!=]==?$/.test(node.operator)) for (const side of [node.left, node.right]) if (isString(side) && hasLetters(side.value)) compared.push({ key: side.value, line: lineAt(side.start) });
        each([node.left, node.right], node.operator === '+' ? position : 'silent');
        return;
      case 'LogicalExpression': each([node.left, node.right], position); return;
      case 'ConditionalExpression': visit(node.test, 'silent'); each([node.consequent, node.alternate], position); return;
      case 'IfStatement': visit(node.test, 'silent'); each([node.consequent, node.alternate], 'open'); return;
      case 'SwitchCase': visit(node.test, 'silent'); each(node.consequent, 'open'); return;
      case 'MemberExpression': visit(node.object, position); if (node.computed) visit(node.property, 'silent'); return;
      case 'VariableDeclarator': visit(node.init, wordTables.test(node.id.name) ? 'words' : 'open'); return;
      case 'Property': {
        if (node.computed) visit(node.key, 'silent');
        const name = keyName(node);
        visit(node.value, position === 'words' && node.value.type !== 'ObjectExpression' ? 'words' : namingKeys.has(name) ? 'named' : silentKeys.test(name) ? 'quiet' : spokenKeys.test(name) ? 'spoken' : 'open');
        return;
      }
      case 'AssignmentExpression': {
        const name = calleeName(node.left);
        visit(node.left, 'silent');
        visit(node.right, spokenTargets.has(name) && node.left.type === 'MemberExpression' ? 'spoken' : silentTargets.has(name) ? 'silent' : 'open');
        return;
      }
      case 'NewExpression': {
        each(node.arguments, silentClasses.has(calleeName(node.callee)) ? 'silent' : 'open');
        return;
      }
      case 'CallExpression': {
        const name = calleeName(node.callee);
        const isSilent = isLogged(node.callee) || silentCalls.has(name) && (node.callee.type !== 'Identifier' || !silentMethods.has(name));
        visit(node.callee, isSilent ? 'silent' : position);
        if (name === 'plural') { visit(node.arguments[0], 'silent'); counted(node); return; }
        if (name === 'setAttribute') { visit(node.arguments[1], spokenAttributes.has(node.arguments[0]?.value) ? 'spoken' : 'silent'); return; }
        const where = isSilent ? 'silent' : spokenCalls.has(name) ? 'spoken' : passingCalls.has(name) ? position : 'open';
        for (const argument of node.arguments) visit(argument, argument.type.includes('Function') ? 'open' : where);
        return;
      }
      case 'ArrowFunctionExpression': case 'FunctionExpression': case 'FunctionDeclaration':
        each(node.params, 'open');
        visit(node.body, node.body.type === 'BlockStatement' || position === 'silent' || position === 'quiet' || position === 'named' ? 'open' : position);
        return;
      case 'ArrayExpression': each(node.elements, position === 'words' && !node.elements.every(isString) ? 'open' : position); return;
      default: each(children(node), carrying.has(node.type) ? position : 'open');
    }
  }
  visit(parseAst(source, { lang }), 'open');
  return { texts, compared, get code() { return render(0, source.length); } };
}

/** Writes the page `html` again in other words, as `rewriteTexts` does for a module. */
export function rewritePage(html, say) {
  const { texts, code } = rewriteTexts(JSON.stringify(html), say);
  const [{ expression }] = parseAst(code).body;
  return { texts, html: expression.type === 'Literal' ? expression.value : expression.quasis[0].value.cooked };
}
