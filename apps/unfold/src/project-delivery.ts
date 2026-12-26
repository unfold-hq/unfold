/** What can prove an acceptance criterion in a pull request. */
export type Proof = 'film' | 'pictures' | 'tests' | 'none';
/** The kinds of work a project chooses a proof for. */
export type ProofKind = 'behaviour' | 'looks' | 'bug' | 'other';
/** How the pull requests of a project show their work: a proof for each kind of work, and whether each names its choices and risks. */
export type Delivery = { proof: Record<ProofKind, Proof>; choices: boolean };

const kinds: Record<ProofKind, string> = {
  behaviour: 'New or changed behaviour on a screen',
  looks: 'Only looks or wording',
  bug: 'A bug',
  other: 'Anything else',
};
const proofs: Record<Proof, string> = {
  film: 'a film of at most 100 seconds that shows each criterion being met, and a picture of the screen before and after',
  pictures: 'a picture of the screen before and after',
  tests: 'one test for each criterion, by name',
  none: 'no proof beyond the description',
};
const bugTest = 'a test that failed before the fix and passes now, by name';
const proofKinds = Object.keys(kinds) as ProofKind[];

const plain = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isProof = (value: unknown): value is Proof => typeof value === 'string' && Object.hasOwn(proofs, value);
const onlyHas = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).every(key => keys.includes(key));

/** Reads a delivery a person chose, or undefined when it names an unknown kind or proof, or leaves one out. */
export function readDelivery(value: unknown): Delivery | undefined {
  if (!plain(value) || !onlyHas(value, ['proof', 'choices']) || typeof value.choices !== 'boolean' || !plain(value.proof)) return undefined;
  const { proof, choices } = value;
  if (!onlyHas(proof, proofKinds) || !proofKinds.every(kind => isProof(proof[kind]))) return undefined;
  return { proof: Object.fromEntries(proofKinds.map(kind => [kind, proof[kind]])) as Delivery['proof'], choices };
}

const proofLine = (kind: ProofKind, proof: Proof) => `- ${kinds[kind]}: ${kind === 'bug' && proof === 'tests' ? bugTest : proofs[proof]}.`;

/** What a delivery tells the agents. It builds on the sections Ploeg already asks for and leaves the repository's own rules standing. */
export function deliveryText({ proof, choices }: Delivery): string {
  return [
    '### How the pull request shows the work',
    'Keep its description under 120 words, outside the parts for developers. List no files and write no report of your work.',
    'After the sections that say what was wrong and what is different now, add a table with every acceptance criterion of the task and its proof.',
    ...(choices ? ['Below the table, add "Choices and risks": at most three lines on what you decided that the task left open, and what could go wrong. Leave it out when there is nothing to say.'] : []),
    `The proof depends on the work:\n\n${proofKinds.map(kind => proofLine(kind, proof[kind])).join('\n')}`,
    'A line in the task that starts with "Proof:" or "Bewijs:" replaces this list.',
    'A criterion is met only after a test or a browser checked it. When you cannot make a proof here, say so at that criterion with the reason, and give the best proof you can make. Show invented data only.',
    'The rules of the repository stay in force. Where they ask more of a pull request, do that too.',
  ].join('\n\n');
}
