import { escape } from './dom.js';
import { dl } from './ui.js';

const proofNames = Object.freeze({ film: 'A film, with before and after', pictures: 'Pictures before and after', tests: 'A test for each criterion', none: 'Only the description' });
const kinds = Object.freeze([
  { key: 'behaviour', label: 'New or changed behaviour on a screen', usual: 'film' },
  { key: 'looks', label: 'Only looks or wording', usual: 'pictures' },
  { key: 'bug', label: 'A bug', usual: 'tests', names: { tests: 'A test that failed before the fix' } },
  { key: 'other', label: 'Anything else', usual: 'tests' },
]);

const proofName = ({ names = {} }, proof) => names[proof] ?? proofNames[proof];

/** What the form shows for a project's delivery: whether it sets one, a proof for each kind of work, and whether to name choices and risks. */
export function deliveryValues(delivery) {
  return { set: Boolean(delivery), proof: Object.fromEntries(kinds.map(({ key, usual }) => [key, delivery?.proof[key] ?? usual])), choices: delivery?.choices ?? false };
}

/** What a person chose in the form `data` came from. */
export function readDeliveryForm(data) {
  return { set: data.has('delivery'), proof: Object.fromEntries(kinds.map(({ key, usual }) => [key, String(data.get(`proof-${key}`) ?? usual)])), choices: data.has('delivery-choices') };
}

/** The delivery a project is saved with, or null when it sets none. */
export const deliveryBody = ({ set, proof, choices }) => set ? { proof, choices } : null;

/** The part of the project form that says how a pull request shows its work. */
export function deliveryFields({ set, proof, choices }) {
  const pick = kind => `<div class="field"><label class="field-label" for="project-proof-${kind.key}">${escape(kind.label)}</label><select id="project-proof-${kind.key}" name="proof-${kind.key}">${Object.keys(proofNames).map(key => `<option value="${key}"${key === proof[kind.key] ? ' selected' : ''}>${escape(proofName(kind, key))}</option>`).join('')}</select></div>`;
  return `<fieldset class="project-delivery"><legend class="field-label">Pull requests</legend><label class="project-check"><input type="checkbox" name="delivery"${set ? ' checked' : ''} aria-describedby="project-delivery-hint"><span>Choose how agents prove their work</span></label><p class="field-hint" id="project-delivery-hint">The description stays short and gives a proof for every acceptance criterion. The rules of the repository still hold.</p><div class="project-delivery-choices">${kinds.map(pick).join('')}<label class="project-check"><input type="checkbox" name="delivery-choices"${choices ? ' checked' : ''}><span>Also name the agent’s choices and risks</span></label><p class="field-hint">For one task, write a line such as “Proof: only tests” in it. An agent that cannot make a film says so and gives other proof.</p></div></fieldset>`;
}

/** How the pull requests of a project show their work, for its page, or '' when it sets nothing. */
export function deliveryShown(delivery) {
  if (!delivery) return '';
  const rows = dl(kinds.map(kind => [kind.label, escape(proofName(kind, delivery.proof[kind.key]))]), { rows: true });
  return `<h3 class="overline">Proof in a pull request</h3><div class="project-proofs">${rows}</div>${delivery.choices ? '<p class="meta">Each pull request also names the agent’s choices and risks.</p>' : ''}`;
}
