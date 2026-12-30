import assert from 'node:assert/strict';
import { test } from 'node:test';

import { codeLines } from './code-lines.ts';

const textOf = (html: string) => html.replace(/<[^>]+>/g, '');

test('a command never breaks inside an option or a path', () => {
  assert.equal(
    codeLines('<pre><code class="language-sh">git diff main -- shop/orders.py\n</code></pre>'),
    '<pre><code class="language-sh"><span class="code-line">git diff main <span class="code-word">--</span> <span class="code-word">shop/orders.py</span></span></code></pre>',
  );
});

test('each line is marked and keeps its indent and its end', () => {
  const html = codeLines('<pre><code>for x; do\n  git add .\ndone\n</code></pre>');
  assert.equal(html.match(/class="code-line"/g)?.length, 3);
  assert.equal(textOf(html), 'for x; do\n  git add .\ndone');
});

test('code in a sentence keeps its words and gets no lines', () => {
  assert.equal(
    codeLines('<p>In <code>../agent-total</code> and <code>git log</code>.</p>'),
    '<p>In <code><span class="code-word">../agent-total</span></code> and <code>git log</code>.</p>',
  );
});

test('a word that is wider than a phone may still break', () => {
  const address = 'https://token.actions.githubusercontent.com';
  assert.doesNotMatch(codeLines(`<pre><code>${address}</code></pre>`), /code-word/);
});

test('an escaped sign counts as one letter', () => {
  assert.match(codeLines('<code>&lt;&lt;&lt;&lt;&lt;&lt;a-b</code>'), /code-word/);
});
