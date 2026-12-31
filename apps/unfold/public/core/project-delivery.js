const proofNames = Object.freeze({ film: 'A film, with before and after', pictures: 'Pictures before and after', tests: 'A test for each criterion', none: 'Only the description' });
/** The kinds of work a project can ask its own proof for, each with the usual one. */
export const deliveryKinds = Object.freeze([
  { key: 'behaviour', label: 'New or changed behaviour on a screen', usual: 'film' },
  { key: 'looks', label: 'Only looks or wording', usual: 'pictures' },
  { key: 'bug', label: 'A bug', usual: 'tests', names: { tests: 'A test that failed before the fix' } },
  { key: 'other', label: 'Anything else', usual: 'tests' },
]);

/** The proofs a project can ask for. */
export const proofs = Object.freeze(Object.keys(proofNames));

/** What a proof is called for a kind of work. */
export const proofName = ({ names = {} }, proof) => names[proof] ?? proofNames[proof];

/** What the form shows for a project's delivery: whether it sets one, a proof for each kind of work, and whether to name choices and risks. */
export function deliveryValues(delivery) {
  return { set: Boolean(delivery), proof: Object.fromEntries(deliveryKinds.map(({ key, usual }) => [key, delivery?.proof[key] ?? usual])), choices: delivery?.choices ?? false };
}

/** What a person chose in the form `data` came from. */
export function readDeliveryForm(data) {
  return { set: data.has('delivery'), proof: Object.fromEntries(deliveryKinds.map(({ key, usual }) => [key, String(data.get(`proof-${key}`) ?? usual)])), choices: data.has('delivery-choices') };
}

/** The delivery a project is saved with, or null when it sets none. */
export const deliveryBody = ({ set, proof, choices }) => set ? { proof, choices } : null;
