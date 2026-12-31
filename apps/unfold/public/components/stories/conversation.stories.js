import { button, composer, message, messageList, stack } from '../index.js';
import { meta, story, words } from './shared.js';

export default meta('Conversation', {
  about: 'A talk between a person and Unfold. News that Unfold writes itself looks different from what somebody said.',
  uses: ['messageList', 'message', 'composer'],
});

export const Talk = story(() => stack([
  messageList([
    message({ own: true, text: 'The confirmation has to show the delivery date.\nAlso in the mail.' }),
    message({ body: '<p>That is one piece of work: the page and the mail use the same text.</p>', extra: button({ label: 'Start it', variant: 'primary', size: 'sm' }) }),
    message({ who: 'Reviewer', time: '<time datetime="2026-10-18T07:30:00Z">12 min ago</time>', text: words.sentence }),
    message({ own: true, who: 'Sam de Vries', text: 'Good.' }),
  ], { label: 'Conversation' }),
  composer({ form: 'story-talk', id: 'co-text', label: 'Your message', placeholder: 'What should change?', actions: button({ label: 'Send', icon: 'send', size: 'sm', variant: 'primary', type: 'submit' }) }),
], { gap: 'xl' }));

export const ComposerWithNote = story(() => composer({ form: 'story-note', id: 'co-note', label: 'Your answer', value: words.long, note: 'The agent goes on when you send it.', actions: [button({ label: 'Stop', icon: 'stop', size: 'sm' }), button({ label: 'Send', size: 'sm', variant: 'primary', type: 'submit' })] }));
