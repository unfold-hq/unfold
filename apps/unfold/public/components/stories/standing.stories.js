import { button, field, form, menu, stack, standing, statusLine } from '../index.js';
import { meta, story, words } from './shared.js';

export default meta('Standing');

const more = [button({ label: 'Pause' }), button({ label: 'Hand it to another agent' }), button({ label: 'Cancel this work', variant: 'danger-ghost' })];

export const YourTurn = story(() => standing({ id: 'st-review', tone: 'review', icon: 'eye', head: 'Ready for your review', sub: 'The tests pass and the reviewer has no findings left. Merging puts it live on staging.', actions: [button({ label: 'Merge', variant: 'primary' }), button({ label: 'Send back' })], more }));
export const Working = story(() => standing({ id: 'st-live', live: true, head: 'An agent is building it', sub: words.sentence, more }));
export const Question = story(() => standing({ id: 'st-ask', tone: 'attention', icon: 'alert', head: 'The agent asks you something', sub: 'Work stands still until you answer.', extra: form({ name: 'story-answer', fields: field({ id: 'st-answer', label: 'Which address must the confirmation use?', type: 'textarea' }), actions: button({ label: 'Answer', variant: 'primary', type: 'submit' }) }) }));
export const Stopped = story(() => standing({ id: 'st-stop', tone: 'danger', icon: 'x-circle', head: 'Stopped: the budget is spent', sub: 'US$ 5,00 of US$ 5,00. What was built is kept.', actions: button({ label: 'Give it US$ 5,00 more', variant: 'primary' }), more }));
export const Done = story(() => standing({ id: 'st-done', icon: 'check-circle', head: 'Merged', sub: 'It is live on staging since 10:42.' }));

export const Lines = story(() => stack([
  statusLine({ live: true, text: 'Running the tests', detail: '312 of 1.240', time: '4 min' }),
  statusLine({ icon: 'clock', text: 'Waits for a machine', detail: 'Two pieces of work go first.' }),
  statusLine({ icon: 'alert', tone: 'attention', text: 'Unfold could not reach GitLab', detail: 'The figures below are from 09:12.' }),
  statusLine({ text: 'Nothing runs now.' }),
]));

export const MoreMenu = {
  args: { draw: () => `${menu({ items: more, align: 'start' })}` },
  play: ({ canvasElement }) => { canvasElement.querySelector('.menu').open = true; },
};
export const DotsMenu = story(() => menu({ items: more, label: 'More about Storefront', iconOnly: true, align: 'start' }));
