import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const publicDir = new URL('../public/', import.meta.url).pathname;
const filesIn = directory => readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? filesIn(join(directory, entry.name)) : [join(directory, entry.name)]);
const drawnBy = filesIn(publicDir).filter(file => /\.(js|html)$/.test(file)).map(file => readFileSync(file, 'utf8')).join('\n');
const styleSheets = readdirSync(join(publicDir, 'components')).filter(file => file.endsWith('.css'));

const classesIn = css => [...new Set([...css.replace(/\/\*[^]*?\*\/|"[^"]*"/g, '').matchAll(/\.([a-z][a-z0-9-]*)/gi)].map(([, name]) => name))];
const standsIn = (name, source) => new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(source);
const isPutTogether = (name, source) => [...name.matchAll(/-/g)].some(({ index }) => source.includes(`${name.slice(0, index + 1)}\${`));
const unusedClasses = (css, source) => classesIn(css).filter(name => !standsIn(name, source) && !isPutTogether(name, source));

test('a shared component carries no style for something nobody draws', () => {
  const unused = styleSheets.flatMap(file => unusedClasses(readFileSync(join(publicDir, 'components', file), 'utf8'), drawnBy).map(name => `${file}: .${name}`));
  assert.deepEqual(unused, []);
});

test('the check finds a class nobody draws, and knows one that is put together from parts', () => {
  const source = 'return `<div class="toast"><b class="toast-${part}"></b></div>`';
  assert.deepEqual(unusedClasses('.toast { gap: 0.5rem; } .toast-icon { flex: none; } .drawer { inset: 0; }', source), ['drawer']);
  assert.deepEqual(unusedClasses('.toast:not(.drawer) > .toast { flex: none; }', source), ['drawer']);
});
