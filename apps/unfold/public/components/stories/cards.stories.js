import { button, cardPicture, cardTile, cardTiles, packStage, packTitle, packTrayItem, toggle } from '../index.js';
import { meta, story, words } from './shared.js';

export default meta('Cards', {
  about: 'Run cards to choose from, and the stage on which a pack of them opens. The card itself is drawn by its own skin.',
  uses: ['cardTiles', 'cardTile', 'cardPicture', 'packStage', 'packTitle', 'packTrayItem'],
});

const face = cardPicture({ words: ['Merged', words.sentence, 'Gilded'] });
const waiting = cardPicture({ sealed: ['Pull waiting', 'Week 50 · 2026 pack'] });

export const ToChooseFrom = story(() => cardTiles([
  cardTile({ title: 'Send the order confirmation in the customer language', picture: face, meta: ['Developer · Gilded', 'Gold foil'], action: 'story-card', data: { id: 1 }, pressed: true }),
  cardTile({ title: 'Validate postcodes', picture: waiting, meta: 'Reviewer · Holo', action: 'story-card', data: { id: 2 } }),
  cardTile({ title: words.sentence, picture: face, meta: 'Reviewer · Matte', action: 'story-card', data: { id: 3 } }),
], { label: 'Your cards' }));
export const OnlyToLookAt = story(() => cardTiles([
  cardTile({ title: 'Validate postcodes', picture: face, meta: 'New · Reverse holo' }),
  cardTile({ title: 'Work Item 118', picture: cardPicture({ words: ['Work Item 118'] }), meta: ['Upgrade · Released', 'No longer in your Teams'] }),
], { label: 'Cards in this pack' }));
export const PackToOpen = story(() => packStage({
  title: 'Week 50 · 2026', sub: '4 cards · 3 new · 1 upgrade', count: '4 cards', note: 'Demo pack. These cards are examples.', hint: 'Press Tear open.', action: 'story-stage', flat: true,
  actions: button({ label: 'Tear open', icon: 'pack', variant: 'primary', kbd: 'Enter' }), aside: [toggle({ id: 'story-sound', label: 'Sound', kind: 'switch' }), '<a href="#packs/odds">See the odds</a>'],
}));
export const WhatCameOut = story(() => `<div class="pack-open"><div class="pack-stage" data-phase="revealed"><div class="pack-title">${packTitle({ kind: 'New card', main: 'Gold foil', level: 3, chance: '0.80% · 1 in 125', extras: ['Alternate art'], about: 'Validate postcodes, Reviewer copy' })}</div></div><div class="pack-side"><ol class="pack-tray" aria-label="Revealed so far">${packTrayItem({ title: 'Validate postcodes', pull: 'Gold foil · Alternate art' })}${packTrayItem({ title: words.sentence, pull: 'Upgrade: Released' })}</ol></div></div>`);
