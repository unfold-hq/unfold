import { namedDate, plural } from './format.js';
import { amount } from './refine-money.js';

/** The wish about a point that was set aside, or undefined. */
export const wishAbout = ({ wishes = [] }, asideId) => wishes.find(wish => wish.asideId === asideId);
/** What a wish is called: its title once it is worked out, and otherwise the words of who asked. */
export const wishName = wish => wish.title || wish.ask;
/** Whether the model works on this wish now. */
export const wishInHand = ({ work }, wish) => work?.kind === 'wish' && work.storyId === wish.id;
/** Why the model could not work this wish out the last time, or ''. */
export const wishFailure = ({ failure, work }, wish) => !work && failure?.kind === 'wish' && failure.storyId === wish.id ? failure.message : '';
/** The titles of the Stories with these ids. */
export const titlesOf = ({ stories }, ids) => ids.flatMap(id => stories.find(story => story.id === id)?.title ?? []);

/** What a wish adds to the amount and the time to agree to: the difference, and what that comes to. Null while there is no amount or it is not worked out. */
export function wishPrice({ amount: view }, { id, changes }) {
  const price = view?.ready && view.estimate?.wishes.find(entry => entry.id === id);
  if (!price) return null;
  const { byCents, byWeeks, endsOn, uncertain } = price;
  const more = [byCents ? byCents > 0 ? `${amount(byCents)} more` : `${amount(-byCents)} less` : 'Fits in the same amount', ...(byWeeks === null ? [] : [byWeeks > 0 ? `${plural(byWeeks, 'week')} later` : 'no later'])];
  const after = [`Then ${amount(price.amountCents)}${endsOn ? ` and done by ${namedDate(`${endsOn}T12:00`)}` : ''}.`, uncertain ? 'Not certain yet, because part of it waits for an answer.' : '', changes.length ? `Without the extra checks on ${plural(changes.length, 'story', 'stories')} you have.` : ''];
  return { more: more.join(', '), after: after.filter(Boolean).join(' ') };
}
