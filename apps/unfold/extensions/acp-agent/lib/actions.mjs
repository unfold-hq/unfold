import { approvePlan, rejectPlan, retryPlan, stopPlan, takeOverPlan } from '../shared/src/work-plans.js';
import { finishPlan, pullRequestPlan, reviewPlan, takeOnPlan, toAgentsPlan } from './own-work.mjs';

/**
 * What a person can do to the Work Item a chat follows, by command. `plan` makes the change and the text the person
 * agrees to, `needs` asks for words the change cannot do without, and `goesOn` says that agents work on it afterwards.
 * `myself` without words is the followed Work Item; with words the chat starts new work of the person's own.
 */
export const actions = {
  approve: { description: 'Approve the proposed Work Item, so its Team starts on it', title: 'Approve', allow: 'Approve', goesOn: true, plan: (detail, _said, demo) => approvePlan(detail, demo) },
  reject: { description: 'Reject the proposed Work Item, with the reason', hint: 'why not', title: 'Reject', allow: 'Reject', needs: 'Write why after `/reject`, so the proposal does not come back.', plan: rejectPlan },
  retry: { description: 'Start the Work Item over when it stopped, with a note if you like', hint: 'note for the agents', title: 'Try again', allow: 'Try again', goesOn: true, plan: retryPlan },
  takeover: { description: 'Take control: the agent stops at a safe point and its branch is yours', title: 'Take control of', allow: 'Take control', next: 'Once it is parked for you, its branch is yours. Push your commits, then give it back with `/handback`.', plan: (detail, _said, demo) => takeOverPlan(detail, demo) },
  handback: { description: 'Give the Work Item to the agents after you took control or did it yourself', hint: 'note for the agents', title: 'Hand back', allow: 'Hand it back', goesOn: true, plan: toAgentsPlan },
  myself: { description: 'Do it yourself: the Work Item this chat follows, a tracker task or new work. You get a branch, and no agent starts', hint: 'nothing, "board/42" or "in acme/web: what you do"', title: 'Do it yourself:', allow: 'I’ll do it', plan: takeOnPlan },
  pr: { description: 'Name the pull request of the work you do yourself, when Unfold did not find it by its branch', hint: 'number', title: 'Name the pull request of', allow: 'Follow this pull request', needs: 'Write its number after `/pr`, such as `/pr 57`.', plan: pullRequestPlan },
  review: { description: 'Have an agent read your own pull request', hint: 'number, when Unfold did not find it', title: 'Have an agent read', allow: 'Have it read', goesOn: true, plan: reviewPlan },
  done: { description: 'Say that the work you do yourself is done, without a pull request', title: 'Finish', allow: 'It is done', plan: finishPlan },
  stop: { description: 'Stop the Work Item for good. Stopping the chat does not do that', title: 'Stop', allow: 'Stop this work', plan: (detail, _said, demo) => stopPlan(detail, demo) },
};
