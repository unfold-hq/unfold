import { crossedBy, enclosedBy, sidesOf, strokeBounds, targetAt, targetOf, touchedBy } from './annotate.js';
import { privateRegions } from './report-capture.js';

const pickable = 'a,button,input,select,textarea,summary,label,img,svg,canvas,h1,h2,h3,h4,p,li,tr,td,th,dt,dd,pre,table,[role],[data-action],[class*="chip"],[class*="badge"],[class*="card"],[class*="stat"],section,article,aside,nav,header,figure';
const controls = 'a,button,summary,label,input,select,textarea,[role="button"],[role="tab"],[role="link"],[role="checkbox"],[data-action]';
const roleNames = { a: 'link', button: 'button', input: 'field', select: 'menu', textarea: 'field', summary: 'disclosure', label: 'label', img: 'image', svg: 'icon', canvas: 'canvas', h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', p: 'text', li: 'list item', tr: 'row', td: 'cell', th: 'column header', dt: 'term', dd: 'value', pre: 'code', table: 'table', section: 'section', article: 'article', aside: 'panel', nav: 'navigation', header: 'header', figure: 'figure', div: 'part', span: 'part' };
const parts = new Set(['section', 'article', 'aside', 'header', 'figure', 'li', 'div']);
const landmarks = new Set(['section', 'article', 'aside', 'nav', 'header']);
const headings = 'h1,h2,h3,h4';
const namedAtOnce = 3;
const containers = 'section,article,aside,nav,header,figure,table,dialog,[role="group"],[role="region"],[class*="card"]:not(a,button)';
const written = 'h1,h2,h3,h4,p';

const forScreenReaders = '.sr-only,.app-visually-hidden';

/** The words somebody sees in an element, or those only a screen reader says when it shows none. */
function words(element) {
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const seen = [];
  const spoken = [];
  for (let node = walker.nextNode(); node && seen.length < 40; node = walker.nextNode()) {
    const said = node.data.trim();
    if (!said || node.parentElement.closest('[hidden]')) continue;
    (node.parentElement.closest(forScreenReaders) ? spoken : seen).push(said);
  }
  return (seen.length ? seen : spoken).join(' ');
}

export function squish(value, max) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * An element the way a person would say it, `button “Approve”`, and the heading of the section it sits in. Text inside
 * a `[data-private]` region is never used, and a part of the page without a heading or label of its own has no name:
 * all its words after each other say nothing.
 */
function nameAndPlace(element, letters = 60) {
  const tag = element.tagName.toLowerCase();
  const role = element.getAttribute('role') || roleNames[tag] || tag;
  const hidden = Boolean(element.closest('[data-private]'));
  const labelled = element.getAttribute('aria-labelledby')?.split(/\s+/).map(id => element.ownerDocument.getElementById(id)).filter(Boolean).map(words).join(' ');
  const field = /^(input|select|textarea)$/.test(tag) ? element.labels?.[0]?.textContent || element.getAttribute('placeholder') : '';
  const headed = parts.has(tag) ? element.querySelector(headings) : null;
  const name = hidden ? '' : squish(element.getAttribute('aria-label') || labelled || field || (headed || !landmarks.has(tag) ? words(headed ?? element) : '') || element.getAttribute('title') || element.getAttribute('alt'), letters);
  const region = element.parentElement?.closest('section,article,aside,dialog,[role="region"]');
  const above = region && !region.closest('[data-private]') ? region.querySelector(headings) : null;
  const heading = above && above !== headed ? squish(words(above), 40) : '';
  return { name: `${role}${name ? ` “${name}”` : ''}`, place: heading !== name ? heading : '' };
}

/**
 * Names a page element for the report: what it is, what it is called and the section it sits in, for example
 * `button “Approve” in “Delivery gate”`.
 * @param {Element} element
 */
export function describeElement(element) {
  const { name, place } = nameAndPlace(element);
  return squish(`${name}${place ? ` in “${place}”` : ''}`, 200);
}

/**
 * Names everything one line was drawn round, for example `button “Copy link”, button “Close” and 2 more in “Runs”`.
 * Without a section they share it says which part of the page holds them.
 * @param {Element[]} elements
 * @param {Element | null} [holder]
 */
export function describeElements(elements, holder = null) {
  if (elements.length === 1 && !holder) return describeElement(elements[0]);
  const all = elements.map(element => nameAndPlace(element, 36));
  const named = all.slice(0, all.length > namedAtOnce + 1 ? namedAtOnce : all.length).map(entry => entry.name);
  const rest = all.length - named.length;
  const items = rest ? [...named, `${rest} more`] : named;
  const list = items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0];
  const [place] = all.map(entry => entry.place);
  const where = place && all.every(entry => entry.place === place) ? ` in “${place}”` : holder ? ` inside ${nameAndPlace(holder, 36).name}` : '';
  return `${list}${where}`;
}

const samples = [[0.5, 0.5], [0.1, 0.2], [0.9, 0.2], [0.1, 0.8], [0.9, 0.8]];

/** The box of an element. A heading or a paragraph is as wide as its words, not as the line it stands on, so the empty rest of that line is no part of it. */
function writtenBox(element) {
  const box = element.getBoundingClientRect();
  if (!element.matches(written)) return box;
  const range = document.createRange();
  range.selectNodeContents(element);
  const words = range.getBoundingClientRect();
  return words.width ? words : box;
}

/** The box of an element without what lies under a bar of Unfold, so a line round a button of the top bar never means the card scrolled away behind it. */
function besideBars(element, { left, top, right, bottom }, bars) {
  for (const bar of element.closest('dialog,[popover]') ? [] : bars) {
    if (bar.element.contains(element) || element.contains(bar.element) || left >= bar.right || right <= bar.left) continue;
    if (top >= bar.top && top < bar.bottom) top = bar.bottom;
    if (bottom > bar.top && bottom <= bar.bottom) bottom = bar.top;
  }
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

/** Whether the person sees any of an element: a part of the page can be scrolled out of its own frame. */
function onScreen(element, box, width, height) {
  const [left, top] = [Math.max(box.left, 0), Math.max(box.top, 0)];
  const [w, h] = [Math.min(box.right, width) - left, Math.min(box.bottom, height) - top];
  return samples.some(([x, y]) => {
    const hit = document.elementFromPoint(left + w * x, top + h * y);
    return hit && (element.contains(hit) || (hit.contains(element) && getComputedStyle(element).pointerEvents === 'none'));
  });
}

/** The parts of the page a person can point at, with where each stands, and the regions that stay private. `exclude` is left out. */
export function snapshotTargets(exclude) {
  const width = document.documentElement.clientWidth;
  const height = document.documentElement.clientHeight;
  const found = [];
  const bars = [...document.querySelectorAll('.app-topbar,.app-tabbar')].map(element => { const { left, top, right, bottom } = element.getBoundingClientRect(); return { element, left, top, right, bottom }; }).filter(bar => bar.bottom > bar.top);
  for (const element of document.body.querySelectorAll(pickable)) {
    if (exclude.contains(element) || element.closest('dialog:not([open]),[data-report-skip]')) continue;
    const box = besideBars(element, writtenBox(element), bars);
    if (box.width < 6 || box.height < 6 || box.bottom <= 0 || box.right <= 0 || box.top >= height || box.left >= width) continue;
    if (box.width * box.height > width * height * 0.5 || !onScreen(element, box, width, height)) continue;
    found.push({ element, x: box.left, y: box.top, w: box.width, h: box.height });
    if (found.length >= 3000) break;
  }
  return { found, byElement: new Map(), hidden: privateRegions(document.body, { exclude, height }), width };
}

const liftIn = targets => target => {
  const control = target.element?.closest(controls);
  return control && control !== target.element ? targets.byElement.get(control) : undefined;
};

/** The part of the page under a point. */
export const partAt = (targets, at) => targetAt(targets.found, at, liftIn(targets));

/**
 * Where an empty spot is, for somebody who cannot see the picture: `inside header “Runs”, between heading “Runs” and
 * button “Refresh”`. Nothing for a mark inside a control or a text, or one that lies over some of them.
 */
function emptySpotWords(targets, region, holder) {
  if (holder && !holder.matches(containers)) return '';
  const { found, width } = targets;
  if (crossedBy(found, region).some(target => !target.element.matches(containers))) return '';
  const sides = sidesOf(found, region, liftIn(targets));
  const reachOf = { left: 0.6 * width, right: 0.6 * width, above: 0.3 * width, below: 0.3 * width };
  const nameBeside = side => {
    for (const target of sides[side]) {
      const gap = { left: region.x - target.x - target.w, right: target.x - region.x - region.w, above: region.y - target.y - target.h, below: target.y - region.y - region.h }[side];
      if (gap > reachOf[side]) return '';
      if ((holder && !holder.contains(target.element)) || target.element.matches('nav,aside')) continue;
      const { name } = nameAndPlace(target.element, 44);
      if (name.includes('“')) return name;
    }
    return '';
  };
  const [left, right] = [nameBeside('left'), nameBeside('right')];
  const [above, below] = left && right ? ['', ''] : [nameBeside('above'), nameBeside('below')];
  const line = left && right ? `between ${left} and ${right}` : left ? `right of ${left}` : right ? `left of ${right}` : '';
  const column = above ? `under ${above}` : below ? `above ${below}` : '';
  const where = line || !above || !below ? [line, column].filter(Boolean).join(' and ') : `between ${above} and ${below}`;
  return where && `${holder ? `inside ${nameAndPlace(holder, 44).name}, ` : 'an empty spot '}${where}`;
}

function regionWords(targets, region) {
  const { found } = targets, lift = liftIn(targets);
  const about = targetOf(found, region, lift);
  const enclosed = enclosedBy(found, region, lift);
  const roundOne = about && !about.inside && !(enclosed.length > 1 && enclosed.includes(about.target));
  if (enclosed.length && !roundOne) return describeElements(enclosed.map(target => target.element), about?.inside ? about.target.element : null);
  const spot = emptySpotWords(targets, region, about?.target.element ?? null);
  if (spot) return spot;
  if (about) return `${about.inside ? 'inside ' : ''}${describeElement(about.target.element)}`;
  const names = [...new Set(touchedBy(found, region, lift).map(target => describeElement(target.element)))];
  return names.length ? `next to ${names.join(' and ')}` : '';
}

/** What a mark points at, in words, or '' when nothing is there. */
export function markWords(targets, mark) {
  if (mark.kind === 'pen') return regionWords(targets, strokeBounds(mark.points));
  if (mark.kind === 'box') return regionWords(targets, mark);
  if (mark.kind !== 'arrow') return '';
  const tip = { x: mark.x2, y: mark.y2 };
  const under = partAt(targets, tip);
  return under ? describeElement(under.element) : regionWords(targets, { ...tip, w: 1, h: 1 });
}
