import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../../', import.meta.url);
const files = globSync('src/{components,layouts,pages}/**/*.astro', { cwd: root });
const BREAKPOINTS = new Set(['40rem', '56rem', '40.01rem', '56.01rem']);

function styles(file: string): string {
  const source = readFileSync(new URL(file, root), 'utf8');
  return [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(([, css]) => css).join('\n');
}

function found(pattern: RegExp, allowed: (value: string) => boolean): string[] {
  return files.flatMap((file) =>
    [...styles(file).matchAll(pattern)]
      .map(([, value]) => value!.trim())
      .filter((value) => !allowed(value))
      .map((value) => `${file}: ${value}`),
  );
}

test('a component takes its type size from the scale', () => {
  const fromScale = (value: string) => value === 'inherit' || value.includes('var(--text-');
  assert.deepEqual(found(/font-size:\s*([^;]+);/g, fromScale), []);
});

test('a component changes its layout only where the whole page does', () => {
  const shared = (value: string) => BREAKPOINTS.has(value);
  assert.deepEqual(found(/@media[^{]*\(m(?:ax|in)-width:\s*([^)]+)\)/g, shared), []);
});

test('a component takes its colours from the tokens, so that they follow the theme', () => {
  assert.deepEqual(
    found(/var\((--brand-(?!font)[\w-]+)\)/g, () => false),
    [],
  );
});

test('a component takes its weight from the tokens', () => {
  const named = (value: string) => /^(var\(--weight-[\w-]+\)|inherit)$/.test(value);
  assert.deepEqual(found(/font-weight:\s*([^;]+);/g, named), []);
});

test('the font file holds every weight and width of the scale', () => {
  const read = (file: string) => readFileSync(new URL(`src/styles/${file}`, root), 'utf8');
  const range = (property: string) => {
    const face = read('brand.css').match(/@font-face \{[^}]*family: 'Archivo';[^}]*\}/)![0];
    const [from, to] = face.match(new RegExp(`${property}: ([\\d.]+)%? ([\\d.]+)`))!.slice(1);
    return (value: number) => value >= Number(from) && value <= Number(to);
  };
  const values = (token: string) =>
    [...read('tokens.css').matchAll(new RegExp(`--${token}-[\\w-]+: ([\\d.]+)`, 'g'))].map(
      ([, value]) => Number(value),
    );
  assert.deepEqual(
    values('weight').filter((value) => !range('font-weight')(value)),
    [],
  );
  assert.deepEqual(
    values('stretch').filter((value) => !range('font-stretch')(value)),
    [],
  );
  assert.ok(values('weight').length > 4 && values('stretch').length > 2);
});
