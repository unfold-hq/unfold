import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const publicDir = new URL('../public/', import.meta.url);
export const allowanceFile = new URL('../test/screen-look.json', import.meta.url);
const looks = /^(?:color|background(?:-color|-image)?|border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?(?:-(?:color|width|style))?|border(?:-[a-z]+)*-radius|box-shadow|text-shadow|font(?:-(?:family|size|weight|stretch))?|line-height|letter-spacing|text-transform)$/;
const noLook = /^(?:0|none|inherit|initial|unset|revert|normal|transparent|currentcolor)(?:\s*!important)?$/i;

/** The stylesheets that belong to one screen, or to the frame around them all. */
export function screenStyles() {
  const manifest = readFileSync(new URL('styles.css', publicDir), 'utf8');
  return [...manifest.matchAll(/@import url\('((?:styles|screens\/[a-z-]+)\/[a-z-]+\.css)'\) layer\((?:shell|views)\)/g)].map(match => match[1]);
}

/**
 * What a stylesheet decides about how things look, instead of leaving it to a component: its colours, lines, corners,
 * shadows and type, and the widths at which it changes. Where things stand is the screen's own business.
 * @param {string} css
 * @returns {string[]}
 */
export function lookOf(css) {
  const declared = [...css.matchAll(/(?<=[{;]\s*)([a-z-]+)\s*:\s*([^;{}]+?)\s*(?=[;}])/g)].filter(([, property, value]) => looks.test(property) && !noLook.test(value)).map(([, property, value]) => `${property}: ${value}`);
  const breakpoints = [...css.matchAll(/@media[^{]*\bwidth\b[^{]*/g)].map(match => match[0].trim());
  return [...declared, ...breakpoints];
}

/** How much of the look each screen sets by itself today. */
export function measureLook() {
  return Object.fromEntries(screenStyles().map(file => [file, lookOf(readFileSync(new URL(file, publicDir), 'utf8')).length]).filter(([, amount]) => amount > 0));
}

/** The allowance after today's measurement: it follows a screen down and never up, and a new screen has none. */
export function lowered(allowed, measured) {
  return Object.fromEntries(Object.entries(measured).filter(([file]) => allowed[file]).map(([file, amount]) => [file, Math.min(amount, allowed[file])]));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const allowed = JSON.parse(readFileSync(allowanceFile, 'utf8'));
  const next = lowered(allowed, measureLook());
  writeFileSync(allowanceFile, `${JSON.stringify(next, null, 2)}\n`);
  const total = amounts => Object.values(amounts).reduce((sum, amount) => sum + amount, 0);
  console.log(`Screens may set ${total(next)} looks of their own, from ${total(allowed)}.`);
}
