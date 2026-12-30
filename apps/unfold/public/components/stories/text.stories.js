import { markdown } from '../../core/markdown.js';
import { stack } from '../index.js';
import { meta, story } from './shared.js';

export default meta('Written text', {
  about: 'What a person or an agent wrote is Markdown in a prose block, at most 72 characters wide. The other styles are for the words around it.',
  uses: [],
});

const brief = '### Brief\nSay in the README that agents may work on this repository **through Unfold**.\n\n- Name the Team that owns it\n- Link the [routing guide](https://example.org/docs/routing)\n- Keep it under 80 words\n\n```sh\nnpm test\n```\n\n> Ask before you change the invoice numbers.\n\n| Role | May write |\n| --- | --- |\n| Builder | Yes |\n| Reviewer | No |';

export const Prose = story(() => `<div class="prose" data-private>${markdown(brief)}</div>`);

export const AroundIt = story(() => stack([
  '<p>What something is</p>',
  '<p class="muted">The sentence about it</p>',
  '<p class="meta">When and where</p>',
  '<p class="overline">A small heading inside a part</p>',
  '<p class="mono">unfold/work-item-101 · 7f3c2a1</p>',
  '<p class="num">1.240,50 · 98,20 · 7,00</p>',
]));
