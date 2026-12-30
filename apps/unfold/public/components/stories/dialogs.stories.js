import { button, dialogFrame, dl, field } from '../index.js';
import { meta, story } from './shared.js';

const framed = (inner, size = '') => `<div class="dialog${size}">${inner}</div>`;

export default meta('Dialogs');

export const Decision = story(() => framed(dialogFrame({ title: 'Cancel this work?', titleId: 'd-1', body: '<p>The agent stops. What it built stays on its branch.</p>', actions: [button({ label: 'Keep it', autofocus: true }), button({ label: 'Cancel this work', variant: 'danger' })] }), ' sm'));
export const Question = story(() => framed(dialogFrame({ form: 'story-dialog', title: 'Correct the agent', titleId: 'd-2', subtitle: 'It reads this before its next step.', body: field({ id: 'd-text', label: 'What it must do differently', type: 'textarea', rows: 4 }), actions: [button({ label: 'Cancel', variant: 'ghost' }), button({ label: 'Send', variant: 'primary', type: 'submit' })], note: 'The work goes on meanwhile.' })));
export const Facts = story(() => framed(dialogFrame({ title: 'What Merge does', titleId: 'd-3', body: dl([['Branch', 'unfold/checkout-date'], ['Into', 'main'], ['Repository', 'acme/storefront-checkout-service']], { rows: true }) })));
