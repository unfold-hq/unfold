import { safeUrl } from './dom.js';
import { buildOrdered } from './refine-scope.js';

/** What people call the project that takes the tickets, such as a List. */
export const placeWord = provider => provider?.levels.at(-1)?.label ?? 'List';
/** The approved Stories in the order they can be built. */
export const approvedInOrder = refinement => buildOrdered(refinement.epics.flatMap(epic => refinement.stories.filter(story => story.epicId === epic.id && story.state === 'approved')));
/** The tickets that stand on the board, by the id of their Story. */
export const ticketsOf = refinement => new Map((refinement.board?.tickets ?? []).filter(ticket => ticket.id).map(ticket => [ticket.storyId, ticket]));
/** The ids of the chosen Stories that have no ticket yet, in build order. */
export function toMake(refinement, off) { const made = ticketsOf(refinement); return approvedInOrder(refinement).filter(story => !made.has(story.id) && !off.has(story.id)).map(story => story.id); }
/** Whether titles read better with their Epic in front: not when most of them name their part already. */
export const epicHelps = refinement => { const stories = approvedInOrder(refinement); return stories.filter(story => /^.{2,40}: /.test(story.title)).length * 2 < stories.length; };

/** Whether the ticket of a Story still says the `same`, or stays `behind` because the Story changed after it was made. Empty without a ticket. */
export function ticketState(refinement, story) {
  const ticket = ticketsOf(refinement).get(story.id);
  return ticket ? ticket.version === story.version ? 'same' : 'behind' : '';
}
/** Where the ticket of a Story stands, or null. */
export const ticketUrl = (refinement, story) => safeUrl(ticketsOf(refinement).get(story.id)?.url);
