import type { Board, PanelState, StartForm, WorkView } from './contract.ts'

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

const base: PanelState = { connection: { phase: 'signed-out', server: '', error: '' }, suggestedServer: '', board: null, problem: '', asked: null }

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
  runs: [{ id: '43', title: 'implementer, Round 3', chip: 'Asked a question', tone: 'warning', summary: 'The brief does not name the status.', at: at - hour }],
  actions: [
    { kind: 'answer', label: 'Answer and go on', tone: 'neutral', primary: true, text: { label: 'Your answer', placeholder: 'What the agent should do', required: true, max: 2000 }, why: '' },
    { kind: 'stop', label: 'Stop this work', tone: 'danger', primary: false, text: null, why: '' },
  ],
  ownStep: null, workspace: { state: 'can-open', note: 'Opens agent/cart-quantities in a worktree of its own.' },
}

export const reviewable: WorkView = {
  ...asking, id: '105', title: 'Round half-cent totals consistently', page: `${server}/#work/105`, state: 'Ready for your review', tone: 'accent', branch: 'agent/rounding', sentence: 'The agents are done.', question: null, runs: [], actions: [asking.actions[1]!],
  change: 'Totals now round half cents to even, in one place.', pullRequest: { url: 'https://github.com/example/order-service/pull/7', label: 'Pull request #7' }, checks: { label: 'Checks passed', tone: 'success' }, reviewable: true,
  workspace: { state: 'no-project', note: 'Add example/order-service to Orca as a project to open this branch here.' },
}

export const myTurn: WorkView = {
  ...asking, id: '112', title: 'Show VAT per line on the order confirmation', page: `${server}/#work/112`, state: 'Your turn', branch: '', sentence: 'You chose to do the implementer step yourself, with your own agent and subscription.', question: null, runs: [], spent: 'Nothing spent yet',
  actions: [{ kind: 'give-to-agent', label: 'Give it to the agent', tone: 'neutral', primary: false, text: null, why: '' }, asking.actions[1]!],
  ownStep: { state: 'waiting', mine: true, sentence: '' }, workspace: { state: 'can-open', note: '' },
}

export const startForm: StartForm = {
  problem: '',
  projects: [{ id: 'cp-1', name: 'Checkout', repositories: ['example/order-service'], team: 'delivery' }, { id: 'cp-2', name: 'Shop', repositories: ['example/order-service', 'example/shop'], team: '' }],
  repositories: ['example/order-service', 'example/shop'],
  teams: [{ id: 'delivery', agents: [{ name: 'Claude Code', label: 'Claude Code' }, { name: 'Own computer', label: 'You, on your own computer' }] }, { id: 'research', agents: [] }],
  suggested: { repository: 'example/order-service', project: 'cp-1' },
}
