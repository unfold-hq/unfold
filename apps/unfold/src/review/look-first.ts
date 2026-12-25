/** One file a change touches, as the forge listed it at the head of the pull request. */
export type ChangedFile = { path: string; status: string };
/** What a Run did that a reviewer should know: a problem of its course, with the moment it was at its worst. */
export type RunRemark = { runId: string; role: string; round: number; problem: string; at: string | null; reason?: string };
/** One thing to look at before the rest of the diff. `asked` is false when the task does not mention it, and null when that says nothing. */
export type LookPoint = { kind: string; title: string; detail: string; asked: boolean | null; paths: string[]; files: number; runId: string | null; role: string; round: number | null; at: string | null };

/** The questions about paths a repository answers in its own way (`cards.rules.repositories`). `marked` are the paths it calls sensitive itself. */
export type PathRules = { test(path: string): boolean; doc(path: string): boolean; marked(path: string): boolean };
export type LookFirstInput = {
  task: string; files: ChangedFile[] | null; lines: number | null; ci: string; remarks: RunRemark[]; rules: PathRules;
};

type Place = { kind: string; title: string; detail: string; paths: readonly RegExp[]; words: RegExp; always: boolean };

/**
 * The places where a small change can do much harm, the most harmful first. `words` tells whether the task speaks of
 * it, in English or Dutch. `always` places are worth a look even then, because a mistake there costs money, data or access.
 */
const places: readonly Place[] = [
  {
    kind: 'secrets', title: 'Changes a file that can hold secrets', detail: 'Check that no key, token or password is in the diff.', always: true,
    paths: [/(^|\/)\.env(\.(?!example|sample|dist|template)[\w-]+)?$/, /\.(pem|key|p12|pfx|tfvars|kubeconfig)$/, /(^|\/)(credentials|secrets?)(\.\w+)?(\/|$)/, /\.sops\.ya?ml$/],
    words: /\b(secrets?|credentials?|sleutels?|geheim\w*)\b/i,
  },
  {
    kind: 'access', title: 'Changes who can sign in or what they may do', detail: 'Try it as somebody who should not have access.', always: true,
    paths: [/(^|[/ _.-])(auth|authn|authz|authentication|authorization|login|signin|sign-in|permissions?|(?<!network[-_ ])polic(y|ies)|acl|rbac|oauth2?|oidc|sso|saml|passwords?)([/ _.-]|$)/i],
    words: /\b(auth\w*|log[- ]?in\w*|inlog\w*|sign[- ]?in\w*|sso|permissions?|access|toegang\w*|rechten|recht|roles?|rol|rollen|polic(y|ies)|passwords?|wachtwoord\w*)\b/i,
  },
  {
    kind: 'money', title: 'Changes code about money', detail: 'Work one amount out yourself. An agent reviewer can miss a wrong one.', always: true,
    paths: [/(^|[/ _.-])(payments?|billing|invoices?|invoicing|pric(e|es|ing)|tax(es)?|vat|refunds?|discounts?|facturen|factuur|betaling(en)?)([/ _.-]|$)/i],
    words: /\b(pric(e|es|ing)|prijs|prijzen|factu\w+|invoices?|betaal\w*|betaling\w*|payments?|btw|vat|tax\w*|korting\w*|discounts?|bedrag\w*|amounts?|totals?|totaal|totalen|billing|refunds?|cents?|euros?)\b/i,
  },
  {
    kind: 'database', title: 'Changes the database', detail: 'Check that it runs on the data you have, and how to go back.', always: true,
    paths: [/(^|\/)(migrations?|migrate|alembic)\//i, /\.sql$/i, /(^|\/)(schema\.prisma|schema\.rb|structure\.sql)$/],
    words: /\b(databases?|migrat\w+|tables?|tabel\w*|columns?|kolom\w*|schema\w*|sql|index(es)?)\b/i,
  },
  {
    kind: 'pipeline', title: 'Changes the CI pipeline', detail: 'It decides which checks run on this change.', always: false,
    paths: [/(^|\/)\.[a-z]+\/(workflows|actions)\//, /(^|\/)\.gitlab-ci[^/]*\.ya?ml$/, /(^|\/)\.(gitlab\/ci|circleci|buildkite)\//, /(^|\/)(Jenkinsfile|bitbucket-pipelines\.yml|azure-pipelines\.yml)$/],
    words: /\b(ci|pipelines?|workflows?|actions?|checks?|runners?|releases?)\b/i,
  },
  {
    kind: 'agents', title: 'Changes what agents are told', detail: 'Agents follow it in every next task.', always: false,
    paths: [/(^|\/)(AGENTS|CLAUDE|GEMINI)\.md$/, /(^|\/)\.(claude|agents|openhands|cursor|codex)\//, /(^|\/)(\.mcp\.json|\.cursorrules|copilot-instructions\.md)$/],
    words: /\b(agents?|agents\.md|claude\w*|instructi\w+|skills?|prompts?|mcp)\b/i,
  },
  {
    kind: 'deployment', title: 'Changes how it is deployed', detail: 'Tests do not show what this does on the server.', always: false,
    paths: [/(^|\/)(Dockerfile|Containerfile)([.-][^/]*)?$/, /(^|\/)(docker-)?compose[^/]*\.ya?ml$/, /(^|\/)(helm|charts?|k8s|kubernetes|terraform|ansible|deploy(ment)?)\//i, /\.tf$/, /(^|\/)nginx[^/]*\.conf$/],
    words: /\b(deploy\w*|docker\w*|helm|charts?|kubernetes|k8s|infra\w*|terraform|containers?|images?|cluster|server)\b/i,
  },
  {
    kind: 'dependencies', title: 'Changes the dependencies', detail: 'Look at what is new and who makes it.', always: false,
    paths: [/(^|\/)(package\.json|composer\.json|go\.mod|pyproject\.toml|requirements[^/]*\.txt|Pipfile|Cargo\.toml|Gemfile|pom\.xml|build\.gradle(\.kts)?|Directory\.Packages\.props|[^/]+\.csproj)$/],
    words: /\b(dependenc\w+|deps|packages?|librar(y|ies)|upgrade\w*|updates?|bump\w*|versions?|versie\w*|afhankelijk\w*|install\w*|cve[-\d]*|vulnerab\w*|kwetsbaar\w*)\b/i,
  },
];

/** A change over one of these is hard to review in one go. */
export const bigChange = Object.freeze({ lines: 600, files: 25 });
const wordsOf = (path: string) => path.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const shownPaths = 3;

const remarks: Readonly<Record<string, { title: string; detail: string }>> = Object.freeze({
  tripwire: { title: 'The agent did something an agent should not do', detail: 'Look at what it was before you trust the rest.' },
  off_brief: { title: 'The agent worked on something the task does not ask for', detail: 'Check that it is not in the change, or that you want it.' },
  judge: { title: 'The agent was off its task, says the AI judge', detail: 'Check that the change is only what the task asks for.' },
  out_of_role: { title: 'A reviewing agent changed files', detail: 'Nobody reviewed that part.' },
});
const reported = new Set(['success', 'failure', 'error', 'running', 'pending']);

function point(kind: string, title: string, detail: string, rest: Partial<LookPoint> = {}): LookPoint {
  return { kind, title, detail, asked: null, paths: [], files: 0, runId: null, role: '', round: null, at: null, ...rest };
}
const whereSeen = ({ runId, role, round, at }: RunRemark) => ({ runId, role, round, at });
const withPaths = (paths: string[]) => ({ paths: paths.slice(0, shownPaths), files: paths.length });

function placePoints(task: string, files: ChangedFile[], rules: PathRules): LookPoint[] {
  const code = files.filter(file => !rules.test(file.path));
  const left = new Set(code.map(file => file.path));
  const named = (path: string) => { const name = path.split('/').at(-1)!; return name.length > 4 && task.toLowerCase().includes(name.toLowerCase()); };
  const points = places.flatMap(place => {
    const found = [...left].filter(path => (place.kind === 'agents' || !rules.doc(path)) && place.paths.some(pattern => pattern.test(path) || pattern.test(wordsOf(path))));
    for (const path of found) left.delete(path);
    const asked = place.words.test(task) || (found.length > 0 && found.every(named));
    return found.length && (place.always || !asked) ? [point(place.kind, place.title, place.detail, { asked, ...withPaths(found) })] : [];
  });
  const marked = [...left].filter(path => rules.marked(path));
  if (marked.length) points.push(point('marked', 'Changes a path this repository calls sensitive', '', { asked: marked.every(named), ...withPaths(marked) }));
  return points;
}

/**
 * What a reviewer should look at before the rest of a change, the most important first. It names only what can be
 * checked: which files the pull request touches, what the task says, and what the agents did on the way. Files it does
 * not know (`files` null) are never guessed.
 */
export function lookFirst({ task, files, lines, ci, remarks: runs, rules }: LookFirstInput): LookPoint[] {
  const known = files ?? [];
  const gone = known.filter(file => file.status === 'deleted' && rules.test(file.path)).map(file => file.path);
  const found = placePoints(task, known, rules);
  const seen = new Set<string>();
  const said = runs.filter(remark => remarks[remark.problem] && !seen.has(remark.problem) && seen.add(remark.problem))
    .map(remark => point(remark.problem, remarks[remark.problem].title, remarks[remark.problem].detail, whereSeen(remark)));
  const testing = reported.has(ci) ? undefined : runs.filter(remark => remark.problem === 'failing_ship').at(-1) ?? runs.filter(remark => remark.problem === 'order').at(-1);
  const bent = runs.filter(remark => remark.problem === 'bent_test').at(-1);
  const bentTests = known.filter(file => rules.test(file.path) && bent?.reason?.includes(file.path.split('/').at(-1)!)).map(file => file.path);
  const code = known.filter(file => !rules.test(file.path) && !rules.doc(file.path) && file.status !== 'deleted');
  const big = known.length >= bigChange.files || (lines ?? 0) >= bigChange.lines;
  return [
    ...said.filter(entry => entry.kind === 'tripwire'),
    ...(gone.length ? [point('tests_removed', `Removes ${plural(gone.length, 'test file', 'test files')}`, `Check that what ${gone.length === 1 ? 'it' : 'they'} covered is still tested.`, withPaths(gone))] : []),
    ...said.filter(entry => entry.kind !== 'tripwire'),
    ...(bent ? [point('bent_test', 'A test failed and the agent changed the test, not the code', `${bent.reason ? `${bent.reason}. ` : ''}Check that it still asks for the right thing.`, { ...whereSeen(bent), ...withPaths(bentTests) })] : []),
    ...found.filter(entry => entry.asked === false),
    ...(testing ? [testing.problem === 'failing_ship' ? point('tests_failed', 'The agent pushed while its last test run had failed', 'CI did not report a result either. Its account may say why.', whereSeen(testing)) : point('untested', 'The agent pushed without running a test', 'CI did not report a result either.', whereSeen(testing))] : []),
    ...found.filter(entry => entry.asked !== false),
    ...(big ? [point('big', `A big change: ${[lines === null ? '' : plural(lines, 'line', 'lines'), plural(known.length, 'file', 'files')].filter(Boolean).join(' in ')}`, 'Go through it in parts.')] : []),
    ...(files && code.length && !known.some(file => rules.test(file.path)) ? [point('no_tests', 'No test changed with it', 'Ask yourself how you would notice if this broke.')] : []),
  ];
}
