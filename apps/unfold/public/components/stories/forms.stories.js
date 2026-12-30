import { budgetInput, button, choices, copyButton, copyLine, dl, field, fieldset, form, stack, toggle, toggleInput } from '../index.js';
import { meta, story, words } from './shared.js';

export default meta('Forms', {
  about: 'A field has a label above it, a hint below it and its own error. A form has one way on.',
  uses: ['field', 'fieldset', 'toggle', 'toggleInput', 'choices', 'form', 'budgetInput', 'copyLine', 'copyButton'],
});

const teams = [{ value: 'careful', label: 'Careful', hint: 'Builds, tests and reviews twice.' }, { value: 'quick', label: 'Quick', hint: 'Builds and tests. For small changes.' }, { value: 'own', label: 'My own', hint: 'Not available with this agent.', disabled: true }];

export const Fields = story(() => stack([
  field({ id: 'f-name', label: 'Name', value: 'Storefront' }),
  field({ id: 'f-colour', label: 'Accent', type: 'color', value: '#5b8cff', trail: '<output class="num" for="f-colour">#5b8cff</output>' }),
  field({ id: 'f-corner', label: 'Corner radius', type: 'range', min: 0, max: 32, value: 12, width: 'sm', trail: '<output class="num" for="f-corner">12px</output>' }),
  field({ id: 'f-goal', label: 'Goal', type: 'textarea', optional: true, hint: 'One or two sentences. Every agent reads them.', maxlength: 2000 }),
  field({ id: 'f-forge', label: 'Where the code lives', type: 'select', value: 'gitlab', width: 'md', options: ['github', { value: 'gitlab', label: 'GitLab' }, { group: 'Your own', options: [{ value: 'gitea', label: 'Gitea' }] }] }),
  field({ id: 'f-budget', label: 'Budget', type: 'money', value: 12.5, width: 'xs', hint: 'For one piece of work.' }),
  field({ id: 'f-wrong', label: 'Address', type: 'url', value: 'git.example', error: 'Start with https://.', hint: 'The address you open in the browser.' }),
  field({ id: 'f-line', label: 'Repository', value: 'acme/storefront', trail: button({ label: 'Check' }) }),
  field({ id: 'f-read', label: 'Reads as', value: 'Set by an administrator', readonly: true }),
  field({ id: 'f-off', label: 'Region', value: 'Europe', disabled: true }),
], { gap: 'lg' }));

export const InlineFilter = story(() => field({ id: 'f-inline', label: 'Person', type: 'select', inline: true, options: ['Everyone', 'Sam de Vries'] }));

export const OneColumn = story(() => form({
  name: 'story-one', label: 'New project', fields: [field({ id: 'o-name', label: 'Name' }), field({ id: 'o-goal', label: 'Goal', type: 'textarea', optional: true })],
  actions: [button({ label: 'Create project', variant: 'primary', type: 'submit' }), button({ label: 'Cancel', variant: 'ghost' })], note: 'You can change all of this later.',
}));

export const TwoColumns = story(() => form({
  name: 'story-two', label: 'Connection', columns: 2, error: 'GitLab did not accept the token.', fields: [
    field({ id: 't-address', label: 'Address', type: 'url' }), field({ id: 't-user', label: 'User name' }),
    field({ id: 't-token', label: 'Access token', type: 'password', autocomplete: 'off' }), field({ id: 't-until', label: 'Valid until', type: 'date' }),
    fieldset({ id: 't-may', legend: 'What agents may do', body: [toggle({ id: 't-push', label: 'Push branches', checked: true }), toggle({ id: 't-merge', label: 'Merge', hint: 'Only after a person approved.' })] }),
  ], actions: button({ label: 'Save', variant: 'primary', type: 'submit' }),
}));

export const OneQuestion = story(() => form({ name: 'story-ask', compact: true, fields: field({ id: 'q-code', label: 'Invitation code', width: 'sm' }), actions: button({ label: 'Continue', variant: 'primary', type: 'submit' }) }));

export const ChoiceLines = story(() => choices({ name: 'c-team', legend: 'Way of working', hint: 'How much checking a change gets.', value: 'careful', options: teams }));
export const ChoiceTiles = story(() => choices({ name: 'c-tile', legend: 'Way of working', look: 'tiles', value: 'quick', options: teams }));
export const SeveralChoices = story(() => choices({ name: 'c-many', legend: 'Tell me when', multiple: true, value: ['careful', 'quick'], options: teams }));

export const Toggles = story(() => stack([
  toggle({ id: 'g-1', label: 'Let agents run the tests', checked: true }),
  toggle({ id: 'g-2', label: 'Follow pre-releases', hint: 'New versions reach you a week earlier, with less testing.', kind: 'switch' }),
  toggle({ id: 'g-3', label: 'Send usage figures', disabled: true, hint: 'An administrator decides this.' }),
]));

export const SwitchNamedElsewhere = story(() => dl([['Follow pre-releases', toggleInput({ id: 'g-4', kind: 'switch', attrs: { 'aria-label': 'Follow pre-releases' } })]], { rows: true }));

export const AmountByItself = story(() => budgetInput({ id: 'f-amount', name: 'amount', value: 5, attrs: 'aria-label="Additional amount"' }));

export const CopyText = story(() => stack([
  copyButton({ text: words.sentence, label: 'Copy the sentence' }),
  copyLine({ label: 'Command', text: 'npx unfold connect --address https://unfold.example.org' }),
  copyLine({ text: 'Fix the failing test in checkout.test.ts.\nIt expects the old date format.\n\nLeave the other tests alone.', multiline: true }),
]));
