import { badge, button, cluster, note, openRow, row, rows, section, stack, standing, stateBadge, statusLine } from './ui.js';
import { escape } from './dom.js';
import { icon, icons } from './icons.js';

const tones = [
  ['live', 'An agent works on it now', 'does nothing'],
  ['attention', 'It stands still until a person answers', 'has to act'],
  ['review', 'A change is ready to read', 'has to act'],
  ['danger', 'It stopped or failed', 'has to act'],
  ['severe', 'Something is wrong for more than one thing', 'is an administrator, and has to act'],
  ['success', 'A check passed, in a list of checks', 'does nothing'],
  ['neutral', 'It goes well, waits or is done', 'does nothing'],
];
const toneRoles = ['bg', 'bg-hover', 'border', 'fg', 'solid', 'emphasis'];
const inkAndPaper = [
  ['Text', 'For what something is, the sentence about it, and when and where.', ['text', 'text-muted', 'text-subtle', 'text-disabled', 'text-inverse', 'text-inverse-muted', 'text-on-solid']],
  ['Paper', 'The page, what stands on it, and what floats above it.', ['bg-canvas', 'bg-surface', 'bg-surface-subtle', 'bg-sunken', 'bg-raised', 'bg-overlay', 'bg-inverse', 'bg-hover', 'bg-active', 'bg-selected', 'bg-selected-hover', 'bg-backdrop', 'bg-skeleton', 'bg-skeleton-shine', 'bg-track']],
  ['Lines and focus', 'A line separates items of one list. The ring shows where the keyboard is.', ['border-subtle', 'border', 'border-strong', 'border-control', 'border-control-strong', 'focus-ring']],
  ['Buttons, links and the selected tab', 'Buttons are ink. Baken, the red of the mark, is for links, focus and what is selected. It never means that something is wrong.', ['accent-fg', 'accent-fg-strong', 'accent-solid', 'accent-solid-hover', 'accent-solid-active', 'accent-on-solid', 'accent-emphasis', 'accent-graphic', 'accent-bg', 'accent-bg-hover', 'accent-border']],
];
const brand = ['vouw', 'baken', 'baken-nacht', 'vel', 'zwerk', 'grafiet', 'grafiet-licht', 'brand-fold'];
const typeScale = [
  ['2xl', '24 / 30', 'The title of a page', 'Show the delivery date', 'title'],
  ['xl', '19 / 26', 'The title of a dialog', 'Cancel this work?', 'title'],
  ['lg', '17 / 24', 'The title of a section', 'What speaks for this change', 'semibold'],
  ['md', '15 / 24', 'Text to read', 'The reviewer found a missing test. The agent is writing it now.'],
  ['sm', '14 / 20', 'Everything else', 'Keep the reservation when a customer changes the pick-up location'],
  ['xs', '13 / 18', 'When and where', '5 min ago, acme/storefront'],
  ['2xs', '12 / 16', 'Keys only', 'Ctrl K'],
  ['mono', '12 / 18', 'Branches, commands and ids', 'unfold/work-item-101', 'mono'],
  ['3xl', '28 / 34', 'A number that stands alone', 'US$ 12,40', 'semibold'],
  ['4xl', '36 / 40', 'Signing in, and nowhere else', 'You decide what ships.', 'title'],
];
const spaces = ['space-0-5', 'space-1', 'space-1-5', 'space-2', 'space-2-5', 'space-3', 'space-4', 'space-5', 'space-6', 'space-8', 'space-10', 'space-12', 'space-16'];
const radii = ['radius-xs', 'radius-sm', 'radius-md', 'radius-lg', 'radius-xl', 'radius-full'];
const shadows = ['shadow-xs', 'shadow-sm', 'shadow-md', 'shadow-lg', 'shadow-xl'];

const sample = markup => `<div class="design-sample">${markup}</div>`;
const swatches = tokens => `<ul class="swatches">${tokens.map(token => `<li class="swatch"><span class="swatch-chip" data-demo-var="${token}"></span><span class="swatch-name">--${escape(token)}</span></li>`).join('')}</ul>`;

const quietList = rows([
  row({ title: 'Show the delivery date on the order confirmation', text: 'Ready for your review. The tests pass.', tone: 'review', icon: 'eye', time: '4 min' }),
  row({ title: 'Fix the login redirect', text: 'The builder runs the tests.', time: '12 min' }),
  row({ title: 'Remove the old importer', text: 'Merged. It is live on staging.', time: '2 h' }),
], { framed: true });

const rules = [
  ['Quiet until it is your turn', 'A screen is ink on paper. A strong colour appears only where a person has to act or where something is wrong. Work that goes well has no colour, no box and no celebration.', quietList],
  ['One screen answers one question', 'Its first line answers it. A screen has at most one primary button, for the thing a person most likely came to do. What they seldom do stands behind More.', standing({ id: 'rule-standing', tone: 'review', icon: 'eye', head: 'Ready for your review', sub: 'The tests pass and the reviewer has no findings left.', actions: button({ label: 'Merge', variant: 'primary' }), more: [button({ label: 'Send back' })] })],
  ['One line for each thing, and it opens in place', 'A list says what a thing is, one sentence about it, and when. Details open under the line, so nobody loses their place.', rows([openRow({ id: 'rule-row', title: 'Read 4 files', body: note({ text: 'cart.js, total.js, lines.js and AGENTS.md' }), open: true }), row({ title: 'Ran the tests', time: '1 min' })])],
  ['The same thing looks the same everywhere', 'A screen arranges shared components and has no look of its own. When a screen needs something new, the component is made first and every screen can use it.', ''],
  ['Space before lines, lines before boxes', 'Distance shows what belongs together. A line separates items of one list. A box is for something that stands apart from the page. Never put a box in a box.', ''],
  ['Say what is true', 'Unknown is not zero. Work that waits says what for. An old figure says how old. The demo says once that it is one.', stack([statusLine({ icon: 'clock', text: 'Waits for a machine', detail: 'Two pieces of work go first.' }), statusLine({ icon: 'alert', tone: 'attention', text: 'Unfold could not reach GitLab', detail: 'The figures below are from 09:12.' })])],
  ['For everyone', 'Everything works with a keyboard, at 390 px, at 200% zoom, in light and in dark, and with reduced motion. This is part of a component, not a later step.', ''],
];

const philosophy = () => `<ol class="design-rules">${rules.map(([title, text, shown]) => `<li class="design-rule"><h2 class="section-title">${escape(title)}</h2><p>${escape(text)}</p>${shown ? sample(shown) : ''}</li>`).join('')}</ol>`;

const bothThemes = () => `<div class="design-schemes">${['light', 'dark'].map(scheme => `<div class="design-sample scheme-${scheme}">${stack([statusLine({ live: true, text: 'Running the tests', detail: '312 of 1.240' }), cluster([badge({ tone: 'attention', glyph: 'alert', label: 'Needs you' }), stateBadge('awaiting_review')]), cluster([button({ label: 'Merge', variant: 'primary' }), button({ label: 'Send back' })])])}</div>`).join('')}</div>`;

const colour = () => [
  section({ title: 'A tone says who has to do something', description: 'Set data-tone and never pick a colour. The words always say the same as the colour.', body: `<ul class="design-tones">${tones.map(([tone, means, person]) => `<li><span class="status-dot" data-tone="${tone}"></span><span class="mono">${tone}</span><span>${escape(means)}. The person ${escape(person)}.</span></li>`).join('')}</ul>` }),
  section({ title: 'Light and dark', description: 'Every colour is one pair, and the theme picks a side.', body: bothThemes() }),
  ...inkAndPaper.map(([title, description, tokens]) => section({ title, description, body: swatches(tokens) })),
  section({ title: 'The colours of each tone', body: swatches(tones.flatMap(([tone]) => toneRoles.map(role => `${tone}-${role}`))) }),
  section({ title: 'The brand', description: 'Only the mark and the sign-in page use these by name.', body: swatches(brand) }),
].join('');

const type = () => section({ title: 'Sizes', description: 'Size and line height in pixels. A screen uses the title of a page, the title of a section, and text.', body: `<ul class="type-scale">${typeScale.map(([size, metric, use, words, style = '']) => `<li class="type-row"><div><div>${escape(use)}</div><div class="meta"><span class="mono">--text-${size}</span> ${metric}</div></div><div class="type-sample" data-demo-size="${size}"${style === 'mono' ? ' data-mono' : style ? ` data-weight="${style}"` : ''}>${escape(words)}</div></li>`).join('')}</ul>` });

const shapes = (kind, tokens) => `<ul class="shape-samples">${tokens.map(token => `<li class="shape-sample ${kind}"><span data-demo-var="${token}"></span><span class="swatch-name">--${token}</span></li>`).join('')}</ul>`;
const space = () => [
  section({ title: 'Space', description: 'Large between sections, middle between the parts of one, small in a line. A screen passes a gap and never sets a margin.', body: `<ul class="scale-list">${spaces.map(token => `<li class="scale-item"><span class="swatch-name">--${token}</span><span class="space-bar" data-demo-var="${token}"></span></li>`).join('')}</ul>` }),
  section({ title: 'Corners', description: 'Middle for almost everything, large for a dialog and the message field.', body: shapes('radius', radii) }),
  section({ title: 'Shadows', description: 'Only for what floats: a menu, a dialog, a toast.', body: shapes('shadow', shadows) }),
].join('');

const glyphs = () => section({ title: 'All icons', description: 'Drawn for Unfold on a grid of 24. An icon takes the colour of the words beside it and never stands alone without a name.', body: `<ul class="icon-grid">${Object.keys(icons).map(name => `<li class="icon-cell">${icon(name)}<span>${escape(name)}</span></li>`).join('')}</ul>` });

/** The pages of the style guide that show what every component is made of, in the order of its list. */
export const foundations = [
  { id: '', label: 'Philosophy', title: 'Quiet until it is your turn', about: 'People hand work to agents so that they can do something else. Unfold says in one glance whether it needs them, and otherwise leaves them alone. When two rules clash, the one that stands first wins.', draw: philosophy },
  { id: 'colour', label: 'Colour', title: 'Colour', about: 'Ink and paper carry the page. Colour is for what needs a person.', draw: colour },
  { id: 'type', label: 'Type', title: 'Type', about: 'Archivo, with titles a little wider than text. No capitals for emphasis and nothing smaller than 12 px.', draw: type },
  { id: 'space', label: 'Space and shape', title: 'Space and shape', about: 'Space says what belongs together, before a line or a box does.', draw: space },
  { id: 'icons', label: 'Icons', title: 'Icons', about: 'An icon helps to find a word again. It does not take its place.', draw: glyphs },
];
