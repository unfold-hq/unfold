import type { Board, PanelState, ProjectOffer, ProjectView, StartForm, StartInput, WorkView } from './contract.ts'

const server = 'https://unfold.example.com'
const hour = 3600_000
const at = Date.UTC(2026, 11, 30, 9)

export const board: Board = {
  groups: [
    { key: 'needs', title: 'Needs you', more: false, rows: [{ id: '109', title: 'Reject negative quantities in the cart API', chip: 'Question for you', tone: 'warning', where: 'example/order-service · delivery', at: at - hour }] },
    { key: 'review', title: 'Ready for your review', more: false, rows: [{ id: '105', title: 'Round half-cent totals consistently', chip: '', tone: 'accent', where: 'example/order-service · delivery', at: at - 2 * hour }] },
  ],
  needs: 1, review: 1, running: 0, here: null,
}

const base: PanelState = { connection: { phase: 'signed-out', server: '', error: '' }, suggestedServer: '', board: null, projects: [], problem: '', asked: null }

export const signedOut: PanelState = { ...base, suggestedServer: server }
export const approving: PanelState = { ...base, connection: { phase: 'approving', server, url: `${server}/api/auth/oidc?editor=1`, userCode: 'BCDF-GHJK' } }
export const password: PanelState = { ...base, connection: { phase: 'password', server, error: 'Name or password is wrong.' } }
export const signedIn: PanelState = { ...base, connection: { phase: 'ready', server, user: 'ada', demo: false }, board }
export const nothingWaits: PanelState = { ...signedIn, board: { groups: [], needs: 0, review: 0, running: 0, here: null } }
export const outOfReach: PanelState = { ...signedIn, problem: `Unfold is unreachable at ${server}.` }

export const asking: WorkView = {
  id: '109', title: 'Reject negative quantities in the cart API', page: `${server}/#work/109`, state: 'Question for you', tone: 'warning', team: 'delivery', repository: 'example/order-service', branch: 'agent/cart-quantities',
  sentence: 'The implementer asked you something and waits for the answer.', next: '', task: 'The cart API must refuse a quantity below 1.', change: '', notDone: '',
  pullRequest: null, checks: null, reviewable: false, spent: '$0.42 spent in 1 attempt', moreQuestions: 0,
  question: { id: 'q43-1', text: 'Which status should a negative quantity get?', from: 'implementer, Round 3', options: [{ answer: '422', consequence: 'Clients can tell it from a malformed body.', advised: true }, { answer: '400', consequence: 'The same as every other bad request.', advised: false }] },
  runs: [{ id: '43', title: 'implementer, Round 3', chip: 'Asked a question', tone: 'warning', summary: 'The brief does not name the status.', at: at - hour }], steps: [],
  actions: [
    { kind: 'answer', label: 'Answer and go on', tone: 'neutral', primary: true, text: { label: 'Your answer', placeholder: 'What the agent should do', required: true, max: 2000 }, why: '' },
    { kind: 'stop', label: 'Stop this work', tone: 'danger', primary: false, text: null, why: '' },
  ],
  ownStep: null, ownWork: null, workspace: { state: 'can-open', note: 'Opens agent/cart-quantities in a worktree of its own.' },
}

export const reviewable: WorkView = {
  ...asking, id: '105', title: 'Round half-cent totals consistently', page: `${server}/#work/105`, state: 'Ready for your review', tone: 'accent', branch: 'agent/rounding', sentence: 'The agents are done.', question: null, runs: [], actions: [asking.actions[1]!],
  change: 'Totals now round half cents to even, in one place.', pullRequest: { url: 'https://github.com/example/order-service/pull/7', label: 'Pull request #7' }, checks: { label: 'Checks passed', tone: 'success' }, reviewable: true,
  workspace: { state: 'no-project', note: 'Add example/order-service to this app as a project to open this branch here.' },
}

export const myTurn: WorkView = {
  ...asking, id: '112', title: 'Show VAT per line on the order confirmation', page: `${server}/#work/112`, state: 'Your turn', branch: '', sentence: "The implementer step waits for your computer. The cluster's own agent does it there, in closed containers.", question: null, runs: [], spent: 'Nothing spent yet',
  actions: [{ kind: 'run-here', label: 'Run it here', tone: 'neutral', primary: true, text: null, why: '' }, { kind: 'to-cluster', label: 'Run it on the cluster', tone: 'neutral', primary: false, text: null, why: '' }, asking.actions[1]!],
  ownStep: { state: 'waiting', mine: true, sentence: '', progress: '', problem: '' }, workspace: { state: 'no-branch', note: '' },
}

export const startingHere: WorkView = { ...myTurn, state: 'Starting here', sentence: 'The implementer step starts on this computer.', actions: [asking.actions[1]!], ownStep: { state: 'starting', mine: true, sentence: '', progress: 'Getting what the agent needs, 1 of 2.', problem: '' } }

export const runningHere: WorkView = {
  ...myTurn, state: 'Runs here', sentence: 'The agent works on this computer, in closed containers.', branch: 'agent/vat-per-line', spent: '$0.12 spent in 1 attempt',
  runs: [{ id: '51', title: 'implementer, Round 1', chip: 'Running', tone: 'accent', summary: '', at: at - hour }],
  steps: [{ id: 'e1', at: at - 120_000, text: 'I look for where the confirmation prints a line.', tone: 'neutral' }, { id: 'c2', at: at - 60_000, text: 'npm test -- confirmation', tone: 'danger' }],
  actions: [{ kind: 'stop-here', label: 'Stop it on this computer', tone: 'neutral', primary: false, text: null, why: '' }, asking.actions[1]!],
  ownStep: { state: 'running', mine: true, sentence: '', progress: '', problem: '' }, workspace: { state: 'can-open', note: 'Opens agent/vat-per-line in a worktree of its own.' },
}

export const onIt: WorkView = {
  ...asking, id: '115', title: 'Show VAT per line on the order confirmation', page: `${server}/#work/115`, state: 'You’re on it', tone: 'accent', branch: 'own/show-vat-per-line', sentence: 'You do this yourself. No agent works on it.', next: 'Push the branch and open a pull request.', question: null, runs: [], spent: 'Nothing spent yet',
  actions: [
    { kind: 'own-pull-request', label: 'Name the pull request', tone: 'neutral', primary: false, text: { label: 'Pull request number', placeholder: '57', required: true, max: 12 }, why: '' },
    { kind: 'own-hand-over', label: 'Let agents finish it', tone: 'neutral', primary: false, text: null, why: '' },
    { kind: 'own-finish', label: 'It is done', tone: 'neutral', primary: false, text: null, why: '' },
    asking.actions[1]!,
  ],
  ownWork: { mine: true, stage: 'working' }, workspace: { state: 'open', note: 'own/show-vat-per-line is open in this app.' },
}

export const startForm: StartForm = {
  problem: '',
  projects: [{ id: 'cp-1', name: 'Checkout', repositories: ['example/order-service'], team: 'delivery' }, { id: 'cp-2', name: 'Shop', repositories: ['example/order-service', 'example/shop'], team: '' }],
  repositories: ['example/order-service', 'example/shop'],
  teams: [{ id: 'delivery', agents: [{ name: 'Claude Code', label: 'Claude Code' }, { name: 'OpenCode', label: 'OpenCode' }], computer: ['', 'Claude Code'] }, { id: 'research', agents: [], computer: [] }],
  suggested: { repository: 'example/order-service', project: 'cp-1' },
  own: { teams: ['delivery', 'research'], team: 'delivery', targets: [{ key: 'orders', repository: 'example/order-service', label: 'example/order-service at main' }, { key: 'shop', repository: 'example/shop', label: 'example/shop at main' }], target: '' },
}

export const ownDraft: StartInput = { project: '', repository: '', team: '', agent: '', title: 'Round half cents', brief: '', here: false, mine: true, target: '', read: false }

const offered: ProjectOffer = { kind: 'offer', id: 'of-1', label: 'Start', title: 'Wrap a gift', brief: 'A person can have an order wrapped.', facts: 'example/order-service · at most $3.00', text: 'Start "Wrap a gift" with Team delivery?', state: 'open', said: '', workItemId: '' }

export const shop: ProjectView = {
  id: 'cp-1', about: { brief: '', repositories: [], files: [], team: '' }, name: 'Web shop', page: `${server}/#projects/cp-1`, goal: 'Customers see the right total.', notes: ['Prices show VAT.'], problem: '', older: false, answering: false, mayTalk: true,
  groups: [
    { key: 'waiting', title: 'Waiting on you', tone: 'warning', rows: [{ holder: { by: 'person', name: 'Ada', chip: 'Ada', tone: 'neutral' }, id: '109', title: 'Reject negative quantities in the cart API', waitsFor: 'Which status should a negative quantity get?', where: 'ada', at: at - hour }] },
    { key: 'working', title: 'Working', tone: 'accent', rows: [{ holder: { by: 'agents', name: '', chip: 'Agents', tone: 'accent' }, id: '110', title: 'Show VAT per line', waitsFor: '', where: 'From Sprint 12', at: at - hour }] },
  ],
  turns: [
    { id: 't-1', text: 'People can wrap a gift and add a message.', stopped: false, doing: '', parts: [offered, { ...offered, id: 'of-2', title: 'Add a gift message', brief: 'A person can add a message to a gift.', text: 'Start "Add a gift message" with Team delivery?' }, { kind: 'said', text: 'Both are ready.' }] },
    { id: 't-2', text: '', stopped: false, doing: '', parts: [{ kind: 'news', id: '109', title: 'Reject negative quantities in the cart API', chip: 'Needs you', tone: 'warning', waitsFor: 'Which status should a negative quantity get?' }] },
  ],
}
