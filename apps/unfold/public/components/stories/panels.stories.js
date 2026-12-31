import { brandPanel, guidePanel, offer, rows, row, sidePanel } from '../index.js';
import { meta, story } from './shared.js';

export default meta('Panels', {
  about: 'What stands beside a screen while the person goes on with it: help, a guide that walks along, and an offer they can wave away.',
  uses: ['sidePanel', 'guidePanel', 'offer', 'brandPanel'],
});

export const BesideTheScreen = story(() => `<aside class="side-panel" aria-labelledby="story-help-title">${sidePanel({ title: 'Help', titleId: 'story-help-title', closeAction: 'story', closeId: 'story-help-close', body: rows([row({ title: 'Answer an agent’s question', action: 'story' }), row({ title: 'Review a pull request', action: 'story' })]) })}</aside>`);
export const AnOffer = story(() => `<div class="offer">${offer({ id: 'story-offer', text: 'New here? Practise with a made-up task. It takes a minute.', label: 'Practise', takeAction: 'story', closeAction: 'story' })}</div>`);
export const WalkingAlong = story(() => `<section class="guide" aria-labelledby="guide-title">${guidePanel({ title: 'Hand the task over', count: 'Step 2 of 4', text: 'Choose the Team that should do it, then press Hand to.', note: 'This is a demo: nothing starts.' })}</section>`);
export const Brand = story(() => brandPanel({ title: 'Agents do the work. You decide what ships.', text: 'Sign in with your organisation.' }));
