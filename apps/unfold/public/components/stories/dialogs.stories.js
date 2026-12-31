import { button, demoNote, dialogFrame, dl, field } from '../index.js';
import { meta, story } from './shared.js';

const framed = (inner, size = '') => `<div class="dialog${size}">${inner}</div>`;

export default meta('Dialogs', {
  about: 'A dialog interrupts, so it asks one question. Its title is the question and its button says what happens.',
  uses: ['dialogFrame', 'demoNote'],
});

export const Decision = story(() => framed(dialogFrame({ title: 'Cancel this work?', titleId: 'd-1', body: '<p>The agent stops. What it built stays on its branch.</p>', actions: [button({ label: 'Keep it', autofocus: true }), button({ label: 'Cancel this work', variant: 'danger' })] }), ' sm'));
export const Question = story(() => framed(dialogFrame({ form: 'story-dialog', title: 'Correct the agent', titleId: 'd-2', subtitle: 'It reads this before its next step.', body: field({ id: 'd-text', label: 'What it must do differently', type: 'textarea', rows: 4 }), actions: [button({ label: 'Cancel', variant: 'ghost' }), button({ label: 'Send', variant: 'primary', type: 'submit' })], note: 'The work goes on meanwhile.' })));
export const Facts = story(() => framed(dialogFrame({ title: 'What Merge does', titleId: 'd-3', body: dl([['Branch', 'unfold/checkout-date'], ['Into', 'main'], ['Repository', 'acme/storefront-checkout-service']], { rows: true }) })));
export const WayToAnother = story(() => framed(dialogFrame({ title: 'Report a problem', titleId: 'd-5', tools: button({ label: 'Your reports', icon: 'inbox', variant: 'ghost', size: 'sm' }), body: '<p>What went wrong?</p>', note: 'The administrators read it.', actions: button({ label: 'Send', variant: 'primary' }) })));
export const InTheDemo = story(() => framed(dialogFrame({ title: 'Start this work?', titleId: 'd-4', body: `<p>An agent begins as soon as there is a machine.</p>${demoNote()}`, actions: [button({ label: 'Not now' }), button({ label: 'Start', variant: 'primary' })] }), ' sm'));
