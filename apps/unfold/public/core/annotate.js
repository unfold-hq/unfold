export const tools = Object.freeze(['pen', 'box', 'arrow', 'text', 'blur']);
export const markColour = '#e5484d';
export const privateColour = '#6e56cf';
export const blurPx = 8;
const minimumSize = 4;
const strokeStep = 2;
const roundIt = 0.35;
const reach = 60;
const enclosed = 0.75;

/**
 * The rectangle two corner points span, with a positive width and height.
 * @param {{ x: number, y: number }} from
 * @param {{ x: number, y: number }} to
 */
export function spanned(from, to) {
  return { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) };
}

/**
 * The two points of an arrow head at the end of a line, each `size` back from the tip at 28° off the line.
 * @returns {[[number, number], [number, number]]}
 */
export function arrowHead(x1, y1, x2, y2, size) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const spread = Math.PI * 28 / 180;
  return [[x2 - size * Math.cos(angle - spread), y2 - size * Math.sin(angle - spread)], [x2 - size * Math.cos(angle + spread), y2 - size * Math.sin(angle + spread)]];
}

/**
 * Turns one drag (or a click, for text) with a tool into a mark, or null when the drag is too small to mean anything.
 * Coordinates are in screenshot pixels.
 */
export function markFrom(tool, from, to, text = '') {
  if (tool === 'text') return text.trim() ? { kind: 'text', x: from.x, y: from.y, text: text.trim().slice(0, 120) } : null;
  if (tool === 'arrow') return Math.hypot(to.x - from.x, to.y - from.y) < minimumSize ? null : { kind: 'arrow', x1: from.x, y1: from.y, x2: to.x, y2: to.y };
  const rect = spanned(from, to);
  return rect.w < minimumSize || rect.h < minimumSize ? null : { kind: tool, ...rect };
}

/**
 * Turns one freehand stroke into a mark, or null when it never left its starting point. Points closer together than a
 * couple of pixels are left out, so a slow hand does not store thousands of them.
 * @param {{ x: number, y: number }[]} points
 * @param {number} [least] how far a stroke must reach to count as one and not as a click
 */
export function strokeFrom(points, least = minimumSize) {
  const kept = [];
  for (const { x, y } of points) {
    const last = kept.at(-1);
    if (!last || Math.hypot(x - last.x, y - last.y) >= strokeStep) kept.push({ x, y });
  }
  const { w, h } = strokeBounds(kept);
  return Math.max(w, h) < least ? null : { kind: 'pen', points: kept };
}

/** The rectangle around every point of a stroke. */
export function strokeBounds(points) {
  if (!points.length) return { x: 0, y: 0, w: 0, h: 0 };
  const xs = points.map(point => point.x);
  const ys = points.map(point => point.y);
  return spanned({ x: Math.min(...xs), y: Math.min(...ys) }, { x: Math.max(...xs), y: Math.max(...ys) });
}

const sharedLength = (start, length, otherStart, otherLength) => Math.max(0, Math.min(start + length, otherStart + otherLength) - Math.max(start, otherStart));

const overlap = (one, other) => sharedLength(one.x, one.w, other.x, other.w) * sharedLength(one.y, one.h, other.y, other.h);

function likeness(one, other) {
  const shared = overlap(one, other);
  return shared && shared / (one.w * one.h + other.w * other.h - shared);
}

const within = (inner, outer) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;

/**
 * What a drawn region is about: the target it was drawn round, or else the smallest target it was drawn inside, with
 * `inside` set. An empty spot where something is missing so still names the part of the page it is in.
 * @template {{ x: number, y: number, w: number, h: number }} T
 * @param {T[]} targets
 * @param {{ x: number, y: number, w: number, h: number }} region
 * @param {(target: T) => T | undefined} [lift]
 * @returns {{ target: T, inside: boolean } | null}
 */
export function targetOf(targets, region, lift = () => undefined) {
  let round = null;
  let holder = null;
  for (const target of targets) {
    const match = likeness(target, region);
    if (!match) continue;
    if (match >= roundIt && (!round || match > round.match)) round = { target, match };
    if (within(region, target) && (!holder || target.w * target.h < holder.w * holder.h)) holder = target;
  }
  if (round) return { target: lift(round.target) ?? round.target, inside: false };
  return holder ? { target: holder, inside: true } : null;
}

/**
 * What somebody drew one line round: every target that lies in the region for at least three quarters, in reading
 * order and without the parts of one that is already named. A circle round three buttons names the three buttons.
 * @template {{ x: number, y: number, w: number, h: number }} T
 * @param {T[]} targets
 * @param {{ x: number, y: number, w: number, h: number }} region
 * @param {(target: T) => T | undefined} [lift]
 * @returns {T[]}
 */
export function enclosedBy(targets, region, lift = () => undefined) {
  const inside = target => overlap(target, region) >= enclosed * target.w * target.h;
  const whole = [...new Set(targets.filter(inside).map(target => lift(target) ?? target))].filter(inside);
  const outer = whole.filter((target, index) => !whole.some((other, at) => other !== target && within(target, other) && (!within(other, target) || at < index)));
  const sameLine = (one, other) => Math.min(one.y + one.h, other.y + other.h) - Math.max(one.y, other.y) > Math.min(one.h, other.h) / 2;
  return outer.sort((a, b) => sameLine(a, b) ? a.x - b.x : a.y - b.y);
}

/** The targets a region lies partly over: not those it is drawn inside. */
export const crossedBy = (targets, region) => targets.filter(target => overlap(target, region) && !within(region, target));

/**
 * What surrounds an empty spot, nearest first on each side: what stands `left` and `right` of it on the same line, and
 * what stands `above` and `below` it in the same column. What the region lies over is on none of them.
 * @template {{ x: number, y: number, w: number, h: number }} T
 * @param {T[]} targets
 * @param {{ x: number, y: number, w: number, h: number }} region
 * @param {(target: T) => T | undefined} [lift]
 * @returns {{ left: T[], right: T[], above: T[], below: T[] }}
 */
export function sidesOf(targets, region, lift = () => undefined) {
  const middle = { x: region.x + region.w / 2, y: region.y + region.h / 2 };
  const around = [...new Set(targets.map(target => lift(target) ?? target))].filter(target => !overlap(target, region));
  const onLine = target => sharedLength(target.y, target.h, region.y, region.h) > Math.min(target.h, region.h) / 2;
  const inColumn = target => !onLine(target) && sharedLength(target.x, target.w, region.x, region.w) > Math.min(target.w, region.w) / 2;
  const nearest = (keep, gap) => around.filter(keep).sort((a, b) => gap(a) - gap(b));
  return {
    left: nearest(target => onLine(target) && target.x < middle.x, target => region.x - target.x - target.w),
    right: nearest(target => onLine(target) && target.x > middle.x, target => target.x - region.x - region.w),
    above: nearest(target => inColumn(target) && target.y < middle.y, target => region.y - target.y - target.h),
    below: nearest(target => inColumn(target) && target.y > middle.y, target => target.y - region.y - region.h),
  };
}

/**
 * The at most two targets a drawn region lies over when it is neither round one nor inside one: what is most like
 * it in place and size comes first. A region in an empty gap takes what lies within a finger's width of it. Text that says where the mark
 * is helps an agent whose model reads no pictures.
 * @template {{ x: number, y: number, w: number, h: number }} T
 * @param {T[]} targets
 * @param {{ x: number, y: number, w: number, h: number }} region
 * @param {(target: T) => T | undefined} [lift]
 * @returns {T[]}
 */
export function touchedBy(targets, region, lift = () => undefined) {
  const covered = area => targets
    .map(target => ({ target, match: likeness(target, area) }))
    .filter(entry => entry.match > 0)
    .sort((a, b) => b.match - a.match);
  const touched = covered(region);
  const nearby = touched.length ? touched : covered({ x: region.x - reach, y: region.y - reach, w: region.w + 2 * reach, h: region.h + 2 * reach });
  const chosen = [];
  for (const entry of nearby) {
    const target = lift(entry.target) ?? entry.target;
    if (chosen.length < 2 && !chosen.some(other => within(target, other) || within(other, target))) chosen.push(target);
  }
  return chosen;
}

/**
 * The smallest of `targets` under `at`, lifted to the control it sits in, so a click on a button's icon picks the
 * button. Targets are page rectangles in screenshot pixels; `lift` names the control a target belongs to, if any.
 * @template {{ x: number, y: number, w: number, h: number }} T
 * @param {T[]} targets
 * @param {{ x: number, y: number }} at
 * @param {(target: T) => T | undefined} [lift]
 * @returns {T | null}
 */
export function targetAt(targets, at, lift = () => undefined) {
  let best = null;
  for (const target of targets) {
    if (at.x < target.x || at.y < target.y || at.x > target.x + target.w || at.y > target.y + target.h) continue;
    if (!best || target.w * target.h < best.w * best.h) best = target;
  }
  return best ? lift(best) ?? best : null;
}

/**
 * The mark one click on a picked target leaves: a box (or a blur) a little larger than the target, inside the
 * screenshot, carrying what the target is.
 */
export function markAround(tool, target, bounds, pad = 4) {
  const x = Math.max(0, target.x - pad);
  const y = Math.max(0, target.y - pad);
  const w = Math.min(bounds.width, target.x + target.w + pad) - x;
  const h = Math.min(bounds.height, target.y + target.h + pad) - y;
  return { kind: tool === 'blur' ? 'blur' : 'box', x, y, w, h, ...(target.label ? { element: target.label } : {}) };
}

const pointing = new Set(['pen', 'box', 'arrow']);

/**
 * The marks that carry a number in the picture: every one that points at something, in the order they were drawn, once
 * there are two or more. The first has number 1. A single mark needs none, a label says its own words and a blur hides.
 * @template {{ kind: string }} T
 * @param {T[]} marks
 * @returns {T[]}
 */
export function numberedMarks(marks) {
  const pointed = marks.filter(mark => pointing.has(mark.kind));
  return pointed.length > 1 ? pointed : [];
}

/**
 * Where the number of a mark goes: just outside its upper left corner so it covers little of what is marked, or on the
 * tail of an arrow so its tip stays free. Never cut off by the edge of the picture.
 * @param {{ kind: string, points?: { x: number, y: number }[], x?: number, y?: number, x1?: number, y1?: number }} mark
 * @param {{ width: number, height: number }} bounds
 * @param {number} radius
 */
export function numberSpot(mark, bounds, radius) {
  const outside = mark.kind === 'arrow' ? 0 : radius / 2;
  const start = mark.kind === 'pen' ? strokeBounds(mark.points) : mark.kind === 'arrow' ? { x: mark.x1, y: mark.y1 } : mark;
  const corner = { x: start.x - outside, y: start.y - outside };
  return { x: Math.min(Math.max(corner.x, radius), bounds.width - radius), y: Math.min(Math.max(corner.y, radius), bounds.height - radius) };
}

/**
 * The marks drawn on one screenshot and how to paint them. Blur marks only ever add blur, so a person can hide more
 * than Unfold blurred automatically, never less.
 * @param {HTMLCanvasElement} base the screenshot, never changed
 */
export function createAnnotation(base, { hidden = [] } = {}) {
  const marks = [];
  const scale = Math.max(1, base.width / 1200, base.height / 900);
  function paint(context, extra, { guides = true } = {}) {
    context.drawImage(base, 0, 0);
    const all = extra && extra.kind !== 'hover' ? [...marks, extra] : marks;
    for (const mark of all.filter(entry => entry.kind === 'blur')) {
      context.save();
      context.beginPath();
      context.rect(mark.x, mark.y, mark.w, mark.h);
      context.clip();
      context.filter = `blur(${blurPx * scale}px)`;
      context.drawImage(base, 0, 0);
      context.restore();
    }
    context.save();
    context.strokeStyle = markColour;
    context.fillStyle = markColour;
    context.lineWidth = 3 * scale;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    for (const mark of all) {
      if (mark.kind === 'pen') paintStroke(context, mark.points, 4 * scale);
      if (mark.kind === 'box') context.strokeRect(mark.x, mark.y, mark.w, mark.h);
      if (mark.kind === 'arrow') {
        context.beginPath();
        context.moveTo(mark.x1, mark.y1);
        context.lineTo(mark.x2, mark.y2);
        const [left, right] = arrowHead(mark.x1, mark.y1, mark.x2, mark.y2, 14 * scale);
        context.moveTo(...left);
        context.lineTo(mark.x2, mark.y2);
        context.lineTo(...right);
        context.stroke();
      }
      if (mark.kind === 'text') {
        context.font = `600 ${16 * scale}px Archivo, system-ui, sans-serif`;
        const width = context.measureText(mark.text).width;
        context.fillRect(mark.x - 4 * scale, mark.y - 18 * scale, width + 8 * scale, 24 * scale);
        context.fillStyle = '#ffffff';
        context.fillText(mark.text, mark.x, mark.y);
        context.fillStyle = markColour;
      }
    }
    context.restore();
    numberedMarks(all).forEach((mark, index) => paintNumber(context, numberSpot(mark, base, 13 * scale), index + 1));
    if (guides) paintGuides(context, scale, extra?.kind === 'hover' ? extra : null);
  }
  function paintNumber(context, { x, y }, number) {
    context.save();
    context.beginPath();
    context.arc(x, y, 12 * scale, 0, Math.PI * 2);
    context.fillStyle = markColour;
    context.fill();
    context.lineWidth = 2 * scale;
    context.strokeStyle = '#ffffff';
    context.stroke();
    context.fillStyle = '#ffffff';
    context.font = `700 ${14 * scale}px Archivo, system-ui, sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(String(number), x, y + scale);
    context.restore();
  }
  function paintStroke(context, points, width) {
    context.save();
    context.lineWidth = width;
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    for (let index = 1; index < points.length - 1; index++) {
      const [at, next] = [points[index], points[index + 1]];
      context.quadraticCurveTo(at.x, at.y, (at.x + next.x) / 2, (at.y + next.y) / 2);
    }
    context.lineTo(points.at(-1).x, points.at(-1).y);
    context.stroke();
    context.restore();
  }
  function paintGuides(context, scale, hover) {
    context.save();
    context.lineWidth = 1.5 * scale;
    context.setLineDash([5 * scale, 4 * scale]);
    context.font = `600 ${11 * scale}px Archivo, system-ui, sans-serif`;
    for (const region of hidden) {
      context.strokeStyle = privateColour;
      context.strokeRect(region.x, region.y, region.w, region.h);
      const label = 'Hidden automatically';
      const width = context.measureText(label).width + 10 * scale;
      if (region.w < width || region.h < 18 * scale) continue;
      context.fillStyle = privateColour;
      context.fillRect(region.x, region.y, width, 16 * scale);
      context.fillStyle = '#ffffff';
      context.fillText(label, region.x + 5 * scale, region.y + 12 * scale);
    }
    if (hover) {
      context.strokeStyle = markColour;
      context.fillStyle = 'rgba(229, 72, 77, 0.10)';
      context.fillRect(hover.x, hover.y, hover.w, hover.h);
      context.strokeRect(hover.x, hover.y, hover.w, hover.h);
    }
    context.restore();
  }
  return {
    marks,
    add(mark) { if (mark) marks.push(mark); },
    undo() { return marks.pop(); },
    clear() { marks.length = 0; },
    paint,
    /** The screenshot with every mark painted in, as the PNG the report files. */
    flatten() {
      const canvas = document.createElement('canvas');
      canvas.width = base.width;
      canvas.height = base.height;
      paint(canvas.getContext('2d'), undefined, { guides: false });
      return canvas;
    },
  };
}

/** The largest screenshot a report carries: within what a report accepts, and small enough to reach an AI client. */
export const largestPicture = 3_700_000;

const pngOf = canvas => new Promise(done => canvas.toBlob(done, 'image/png'));

/**
 * The canvas as a PNG of at most `limit` bytes, made smaller until it fits. A screen full of photographs can be
 * several times as large as a page of text.
 * @returns {Promise<Blob>}
 */
export async function pngWithin(canvas, limit = largestPicture) {
  const png = await pngOf(canvas);
  if (png.size <= limit) return png;
  const ratio = Math.min(0.9, Math.sqrt(limit / png.size));
  const smaller = document.createElement('canvas');
  smaller.width = Math.floor(canvas.width * ratio);
  smaller.height = Math.floor(canvas.height * ratio);
  smaller.getContext('2d').drawImage(canvas, 0, 0, smaller.width, smaller.height);
  return pngWithin(smaller, limit);
}
