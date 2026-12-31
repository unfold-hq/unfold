import { button, copyLine, field, guidedSteps, note } from '../index.js';
import { meta, story } from './shared.js';

export default meta('Things to do in order', {
  about: 'What a person does one after the other. One step is open; what is done folds away.',
  uses: ['guidedSteps'],
});

const connect = state => [
  { title: 'Say where your code lives', state: 'done', result: 'gitlab.example.org' },
  { title: 'Give Unfold access', state, result: state === 'wrong' ? 'GitLab did not accept the token. It may miss the scope “api”.' : undefined, body: [note({ text: 'Make a token in GitLab with the scope “api” and paste it here.' }), field({ id: `gs-token-${state}`, label: 'Access token', type: 'password', autocomplete: 'off', width: 'md' })], actions: [button({ label: 'Check it', variant: 'primary' }), button({ label: 'Open GitLab', icon: 'external', variant: 'ghost' })] },
  { title: 'Choose repositories' },
  { title: 'Try it with one task' },
];

export const OneIsDue = story(() => guidedSteps(connect('now'), { label: 'Connect GitLab' }));
export const OneWentWrong = story(() => guidedSteps(connect('wrong'), { label: 'Connect GitLab' }));
export const AllDone = story(() => guidedSteps(connect('done').map(step => ({ ...step, state: 'done' })), { label: 'Connect GitLab' }));
export const Instructions = story(() => guidedSteps([
  { title: 'Install the plugin', body: copyLine({ text: 'claude plugin install unfold' }) },
  { title: 'Sign in', body: note({ text: 'The browser opens and asks whether this computer may work for you.' }) },
  { title: 'Pick up a task', body: copyLine({ text: 'claude "/unfold:next"' }) },
], { label: 'Connect Claude Code', all: true }));
