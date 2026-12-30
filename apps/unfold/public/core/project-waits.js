import { waitsForPerson } from './project-work.js';

/** How many answers between agents wait for a person's yes. */
export const proposedAnswers = coordination => coordination?.messages.filter(message => message.state === 'proposed').length ?? 0;

/** How many things in a project wait for a person: work that stopped, asks or is ready for review, and answers between agents. */
export const waitsHere = (work, coordination = null) => work.filter(({ state }) => waitsForPerson(state)).length + proposedAnswers(coordination);
