import { button, cluster, film, markStage, markWaiting, pictures, row, rows, thumbnail } from '../index.js';
import { meta, story, words } from './shared.js';

export default meta('Pictures', {
  about: 'What somebody saw on a screen: to look at, to know a line of a list by, or to draw on.',
  uses: ['pictures', 'film', 'thumbnail', 'markStage', 'markWaiting'],
});

const drawn = accent => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400"><rect width="640" height="400" fill="#f4f4ef"/><rect width="120" height="400" fill="#101418"/><rect x="160" y="40" width="240" height="24" fill="#101418"/><rect x="160" y="96" width="420" height="56" fill="#d9dad3"/><rect x="160" y="176" width="420" height="56" fill="${accent}"/></svg>`)}`;
const [before, after] = ['#d9dad3', '#2f8f5b'].map(drawn);

export const BeforeAndAfter = story(() => pictures([
  { src: before, alt: 'The order page before the change', caption: 'Before', opens: 'Open the picture from before' },
  { src: after, alt: 'The order page after the change', caption: 'After', opens: 'Open the picture from after' },
], { label: 'The order page' }));
export const OnePicture = story(() => pictures([{ src: after, alt: 'The order page', opens: 'Open the picture' }]));
export const Film = story(() => film({ id: 'story-film', src: '', poster: after, label: 'The change in use' }));
export const LinesWithAPicture = story(() => rows([
  row({ title: 'Missing on Orders: a filter', href: '#reports', lead: thumbnail({ src: before }), meta: ['Sam de Vries', 'Missing'] }),
  row({ title: words.sentence, href: '#reports', lead: thumbnail(), meta: ['Without a picture'] }),
], { framed: true, label: 'Reports' }));
export const DrawOnIt = story(() => markStage({
  label: 'Screenshot', toolsLabel: 'Mark up the screenshot', action: 'story-tool', tool: 'pen', waiting: 'Taking a screenshot of the page…', hint: 'Draw round what you mean, or click a thing to box it.',
  tools: [{ id: 'pen', icon: 'marker', label: 'Marker', key: 'm', hint: 'Draw round what you mean' }, { id: 'box', icon: 'square', label: 'Highlight', key: 'h', hint: 'Drag a box' }, { id: 'blur', icon: 'blur', label: 'Hide', key: 'b', hint: 'Blur what is private' }],
  more: button({ label: 'Undo', icon: 'undo', variant: 'ghost', size: 'sm', disabled: true, ariaLabel: 'Undo' }),
}));
export const NoPictureYet = story(() => cluster([markWaiting('Taking a screenshot of the page…'), markWaiting('No picture came along. Choose one, or go on without one.', { failed: true })], { gap: 'xl' }));
