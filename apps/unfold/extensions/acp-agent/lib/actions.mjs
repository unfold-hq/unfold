import { approvePlan, handBackPlan, rejectPlan, retryPlan, stopPlan, takeOverPlan } from '../shared/src/work-plans.js';

/**
 * What a person can do to the Work Item a chat follows, by command. `plan` makes the change and the text the person
 * agrees to, `needs` asks for words the change cannot do without, and `goesOn` says that agents work on it afterwards.
 */
export const actions = {
  approve: { description: 'Approve the proposed Work Item, so its Team starts on it', title: 'Approve', allow: 'Approve', goesOn: true, plan: (detail, _said, demo) => approvePlan(detail, demo) },
  reject: { description: 'Reject the proposed Work Item, with the reason', hint: 'why not', title: 'Reject', allow: 'Reject', needs: 'Write why after `/reject`, so the proposal does not come back.', plan: rejectPlan },
  retry: { description: 'Start the Work Item over when it stopped, with a note if you like', hint: 'note for the agents', title: 'Try again', allow: 'Try again', goesOn: true, plan: retryPlan },
  takeover: { description: 'Take control: the agent stops at a safe point and its branch is yours', title: 'Take control of', allow: 'Take control', next: 'Once it is parked for you, its branch is yours. Push your commits, then give it back with `/handback`.', plan: (detail, _said, demo) => takeOverPlan(detail, demo) },
  handback: { description: 'Give the Work Item back to the agents after you took control', hint: 'note for the agents', title: 'Hand back', allow: 'Hand it back', goesOn: true, plan: handBackPlan },
  stop: { description: 'Stop the Work Item for good. Stopping the chat does not do that', title: 'Stop', allow: 'Stop this work', plan: (detail, _said, demo) => stopPlan(detail, demo) },
};
