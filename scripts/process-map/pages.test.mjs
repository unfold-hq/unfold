import assert from 'node:assert/strict';
import { test } from 'node:test';
import { html, inline } from './html.mjs';
import { pinnedPloeg } from './repositories.mjs';
import { headingOf, sourceLink } from './sources.mjs';

const repositories = { app: { ref: 'v2', web: 'https://example.org/app/blob/{ref}/{path}' } };
const content = { 'src/api.go': 'package api\n\n// Take is called by Serve\nfunc Take() {}\n', 'docs/guide.md': '---\ntitle: x\n---\n\n# Take `work`\n' };
const files = { file: ({ path }) => content[path] };

test('text from the model cannot become markup', () => {
  assert.equal(html`<p title="${'"x"'}">${'<b>&</b>'}</p>`.toString(), '<p title="&quot;x&quot;">&lt;b&gt;&amp;&lt;/b&gt;</p>');
  assert.equal(inline('**<i>** and `<u>`').toString(), '<strong>&lt;i&gt;</strong> and <code>&lt;u&gt;</code>');
});

test('a source links to the line that defines it, at the version it was checked against', () => {
  assert.deepEqual(sourceLink('app:src/api.go#Take', repositories, files), {
    label: 'Take in api.go',
    detail: 'app: src/api.go',
    href: 'https://example.org/app/blob/v2/src/api.go#L4',
  });
});

test('a quoted source links to the line with those words', () => {
  assert.deepEqual(sourceLink('app:src/api.go#"called by Serve"', repositories, files), {
    label: 'api.go',
    detail: 'called by Serve',
    href: 'https://example.org/app/blob/v2/src/api.go#L3',
  });
});

test('a guide is called by its own title and has no line', () => {
  assert.equal(headingOf('app:docs/guide.md', files), 'Take work');
  assert.equal(sourceLink('app:docs/guide.md', repositories, files).href, 'https://example.org/app/blob/v2/docs/guide.md');
});

test('the weekly check reads the Ploeg version Unfold is pinned to', () => {
  assert.equal(pinnedPloeg(JSON.stringify({ contract: 'registry.example.org/ploeg-contract:0.2.0-rc.7@sha256:abc' })), 'v0.2.0-rc.7');
});
