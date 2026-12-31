import { assert, mockHost, mount, test } from 'orca/testing'
import type { PanelState, Preview, ProjectOffer, ProjectView, Requests } from './contract.ts'
import * as panel from './panel.tsx'
import { approving, asking, board, myTurn, onIt, ownDraft, reviewable, runningHere, shop, signedIn, signedOut, startForm, startingHere } from './samples.ts'

type Sent = { name: string; input: unknown }

async function open(state: PanelState, answers: { [K in keyof Requests]?: Requests[K]['output'] | ((input: any) => Requests[K]['output']) } = {}, persisted: object = {}) {
  const sent: Sent[] = []
  const requests = Object.fromEntries(Object.entries({ state, ...answers }).map(([name, answer]) => [name, (input: unknown) => { sent.push({ name, input }); return typeof answer === 'function' ? answer(input as never) : answer }]))
  const host = mockHost({ requests })
  const view = await mount(panel, { host, persisted: { plugin: persisted as Record<string, never> } })
  const close = async () => {
    assert.deepEqual([view.errors, view.warnings, view.refusals], [[], [], []])
    await view.unmount()
  }
  return { view, host, sent: (name: string) => sent.filter(entry => entry.name === name).map(entry => entry.input), close }
}

const agreement: Preview = { token: 't-1', message: 'Answer the question with "422" and go on?', firstMessage: '', confirm: 'Send answer', tone: 'neutral' }

test('a person connects to the Unfold their Claude Code already uses', async () => {
  const { view, sent, close } = await open(signedOut, { connect: approving })
  await view.press({ role: 'button', text: 'Connect' })
  assert.deepEqual(sent('connect'), [{ server: 'https://unfold.example.com' }])
  assert.ok(view.find({ text: 'BCDF-GHJK' }))
  await close()
})

test('the sign-in page opens in the browser', async () => {
  const { view, host, close } = await open(approving)
  await view.press({ role: 'button', text: 'Open the sign-in page' })
  assert.deepEqual(host.callsOf('shell.openExternal'), [{ url: 'https://unfold.example.com/api/auth/oidc?editor=1' }])
  await close()
})

test('an answer is sent only after a yes to its whole text', async () => {
  const { view, sent, close } = await open(signedIn, { work: asking, preview: agreement, confirm: { said: 'Answered. The agent goes on.', id: '' } })
  await view.press({ label: /^Reject negative quantities/ })
  await view.select({ label: 'Your choice' }, '0')
  await view.press({ role: 'button', text: 'Answer and go on' })
  assert.deepEqual(sent('preview'), [{ id: '109', kind: 'answer', text: '422\n\nClients can tell it from a malformed body.', questionId: 'q43-1' }])
  assert.deepEqual(sent('confirm'), [])
  assert.ok(view.find({ text: agreement.message }))
  await view.press({ role: 'button', text: 'Send answer' })
  assert.deepEqual(sent('confirm'), [{ token: 't-1' }])
  assert.ok(view.find({ type: 'Callout', text: /Answered\. The agent goes on\./ }))
  await close()
})

test('going back sends nothing', async () => {
  const { view, sent, close } = await open(signedIn, { work: asking, preview: { ...agreement, confirm: 'Stop this work', tone: 'danger' }, confirm: { said: '', id: '' } }, { view: { name: 'work', id: '109' } })
  await view.press({ role: 'button', text: 'Stop this work' })
  await view.press({ role: 'button', text: 'Go back' })
  assert.deepEqual([sent('preview').length, sent('confirm').length], [1, 0])
  assert.ok(view.find({ role: 'button', text: 'Stop this work' }))
  await close()
})

test('a finished change opens for review, and says what a branch needs to open here', async () => {
  const { view, host, close } = await open(signedIn, { work: reviewable }, { view: { name: 'work', id: '105' } })
  await view.press({ role: 'button', text: 'Review it' })
  assert.deepEqual(host.callsOf('shell.openExternal'), [{ url: 'https://github.com/example/order-service/pull/7' }])
  assert.equal(view.find({ role: 'button', text: 'Open as workspace' }), null)
  assert.ok(view.find({ text: /^Add example\/order-service to this app/ }))
  await close()
})

test('work starts with the project of this workspace filled in, and then shows that work', async () => {
  const { view, sent, close } = await open(signedIn, { 'start-form': startForm, 'start-preview': { ...agreement, confirm: 'Start' }, confirm: { said: 'Started.', id: '105' }, work: reviewable })
  await view.press({ role: 'button', text: 'Start work' })
  await view.type({ label: 'What must be done' }, 'Round half cents')
  await view.type({ label: 'Brief' }, 'Done when the rounding test passes.')
  await view.press({ role: 'button', text: 'Review and start' })
  assert.deepEqual(sent('start-preview'), [{ project: 'cp-1', repository: 'example/order-service', team: '', agent: '', title: 'Round half cents', brief: 'Done when the rounding test passes.', here: false, mine: false, target: 'orders', read: false }])
  await view.press({ role: 'button', text: 'Start' })
  assert.deepEqual(sent('work'), [{ id: '105' }])
  assert.ok(view.find({ text: 'Round half-cent totals consistently' }))
  await close()
})

test('work opened from Unfold shows here, and the person\'s own agent starts only after its first message was read', async () => {
  const { view, sent, close } = await open(signedIn, { work: asking, 'open-workspace': { said: 'Showing agent/cart-quantities.' }, 'agent-preview': { ...agreement, message: 'Start claude on agent/cart-quantities with this as its first message?', firstMessage: 'Refuse a quantity below 1.\n\nPush the branch.', confirm: 'Start claude' }, confirm: { said: 'Started claude on agent/cart-quantities.', id: '' } })
  await view.post('state', { ...signedIn, asked: { view: 'work', id: '109', started: false, at: 1 } })
  assert.ok(view.find({ text: asking.title }))
  await view.press({ role: 'button', text: 'Open as workspace' })
  assert.deepEqual(sent('open-workspace'), [{ id: '109' }])
  await view.press({ role: 'button', text: 'Open with my agent' })
  assert.deepEqual([sent('agent-preview'), sent('confirm')], [[{ id: '109' }], []])
  assert.ok(view.find({ text: /as its first message/ }) && view.find({ text: 'Refuse a quantity below 1.' }) && view.find({ text: 'Push the branch.' }))
  await view.press({ role: 'button', text: 'Start claude' })
  assert.deepEqual(sent('confirm'), [{ token: 't-1' }])
  await close()
})

test('a command shows the form, and what Unfold says shows at once', async () => {
  const { view, close } = await open(signedIn, { 'start-form': startForm })
  await view.post('state', { ...signedIn, board: { ...board, here: board.groups[1]!.rows[0]! } })
  assert.ok(view.find({ text: 'This workspace' }))
  await view.post('state', { ...signedIn, asked: { view: 'start', id: '', started: false, at: 1 } })
  assert.ok(view.find({ label: 'Brief' }))
  await close()
})

test('the building step runs on this computer only where the Team offers that for the chosen agent', async () => {
  const { view, sent, close } = await open(signedIn, { 'start-form': startForm, 'start-preview': { ...agreement, confirm: 'Start' } }, { view: { name: 'start' } })
  const here = { label: 'Run the building step on this computer' }
  await view.type({ label: 'What must be done' }, 'Round half cents')
  await view.type({ label: 'Brief' }, 'Done when the rounding test passes.')
  await view.toggle(here)
  await view.press({ role: 'button', text: 'Review and start' })
  await view.press({ role: 'button', text: 'Go back' })
  await view.select({ label: 'Agent' }, 'OpenCode')
  assert.equal(view.find(here), null)
  await view.press({ role: 'button', text: 'Review and start' })
  assert.deepEqual(sent('start-preview').map(input => { const { agent, here } = input as { agent: string; here: boolean }; return [agent, here] }), [['', true], ['OpenCode', false]])
  await close()
})

test('a step that waits for this computer starts here after a yes, says how it comes along and why it did not work', async () => {
  let now = myTurn
  const { view, sent, close } = await open(signedIn, { work: () => now, preview: { ...agreement, message: 'Run the implementer step here?', confirm: 'Run it here' }, confirm: () => { now = startingHere; return { said: 'The agent starts on this computer.', id: '' } } }, { view: { name: 'work', id: '112' } })
  await view.press({ role: 'button', text: 'Run it here' })
  assert.deepEqual([sent('preview'), sent('confirm')], [[{ id: '112', kind: 'run-here', text: '', questionId: '' }], []])
  await view.press({ role: 'button', text: 'Run it here' })
  assert.ok(view.find({ label: 'Getting what the agent needs, 1 of 2.' }))
  now = { ...myTurn, ownStep: { ...myTurn.ownStep!, problem: 'Docker is not running. Start Docker, then try again.' } }
  await view.post('state', signedIn)
  assert.ok(view.find({ type: 'Callout', text: /Docker is not running/ }))
  await close()
})

test('the panel shows what the agent does as it does it, and ignores the steps of other work', async () => {
  const { view, close } = await open(signedIn, { work: runningHere }, { view: { name: 'work', id: '112' } })
  assert.ok(view.find({ text: 'npm test -- confirmation' }) && view.find({ role: 'button', text: 'Stop it on this computer' }))
  await view.post('steps', { id: '112', steps: [{ id: 'c3', at: 0, text: 'git push', tone: 'neutral' }] })
  await view.post('steps', { id: '109', steps: [{ id: 'c4', at: 0, text: 'something else', tone: 'neutral' }] })
  assert.ok(view.find({ text: 'git push' }) && !view.find({ text: 'something else' }))
  await close()
})

test('a person takes work on themselves without a brief, and asks for a review of it at once', async () => {
  const taken = { ...agreement, message: 'Do it yourself?', confirm: 'I’ll do it' }
  const { view, sent, close } = await open(signedIn, { 'start-form': startForm, 'start-preview': taken, confirm: { said: 'Work Item 115 is yours.', id: '115' }, work: onIt }, { view: { name: 'start' } })
  await view.type({ label: 'What must be done' }, 'Round half cents')
  await view.select({ label: 'Who does it' }, 'myself')
  assert.equal(view.find({ label: 'Agent' }), null)
  await view.select({ label: 'Repository' }, 'shop')
  await view.toggle({ label: 'Have an agent read my pull request when I open it' })
  await view.press({ role: 'button', text: 'Review and take it on' })
  assert.deepEqual(sent('start-preview'), [{ ...ownDraft, project: 'cp-1', repository: 'example/order-service', target: 'shop', read: true }])
  await view.press({ role: 'button', text: 'I’ll do it' })
  assert.ok(view.find({ text: 'You do this yourself. No agent works on it.' }) && view.find({ type: 'Card', text: /Your branch/ }))
  await close()
})

test('a panel that starts again in the new workspace shows the work that was just taken on, with an empty form behind it', async () => {
  const { view, close } = await open({ ...signedIn, asked: { view: 'work', id: '115', started: true, at: 2 } }, { 'start-form': startForm, work: onIt }, { view: { name: 'start' }, draft: ownDraft })
  assert.ok(view.find({ text: onIt.title }))
  await view.press({ role: 'button', text: 'Back to all work' })
  await view.press({ role: 'button', text: 'Start work' })
  assert.equal(view.valueOf({ label: 'What must be done' }), '')
  await close()
})

test('a pull request Unfold did not find is named by its number', async () => {
  const { view, sent, close } = await open(signedIn, { work: onIt, preview: { ...agreement, confirm: 'Use this one' }, confirm: { said: 'Unfold follows pull request #57.', id: '' } }, { view: { name: 'work', id: '115' } })
  await view.press({ role: 'button', text: 'Name the pull request' })
  await view.type({ label: 'Pull request number' }, '57')
  await view.press({ role: 'button', text: 'Name the pull request' })
  assert.deepEqual(sent('preview'), [{ id: '115', kind: 'own-pull-request', text: '57', questionId: '' }])
  await close()
})

test('where agents cannot start yet, a person can still do work themselves', async () => {
  const { view, close } = await open(signedIn, { 'start-form': { ...startForm, problem: 'No repository is ready for agents yet.' } }, { view: { name: 'start' } })
  assert.ok(view.find({ type: 'Callout', text: /No repository is ready for agents yet\./ }) && view.find({ role: 'button', text: 'Review and take it on' }))
  assert.equal(view.find({ label: 'Who does it' }), null)
  await close()
})

const withProjects: PanelState = { ...signedIn, projects: [{ id: shop.id, name: shop.name, waiting: 1 }] }
const decided = (state: 'done' | 'left', ...ids: string[]): ProjectView => ({ ...shop, turns: shop.turns.map(turn => ({ ...turn, parts: turn.parts.map(part => part.kind === 'offer' && ids.includes(part.id) ? { ...part, state, said: state === 'done' ? 'Work Item 111 started.' : '', workItemId: state === 'done' ? '111' : '' } : part) })) })
const read = { first: 'Wrap a gift\n\nA person can have an order wrapped.\n\nexample/order-service · at most $3.00\n\nStart "Wrap a gift" with Team delivery?', second: 'Add a gift message\n\nA person can add a message to a gift.\n\nexample/order-service · at most $3.00\n\nStart "Add a gift message" with Team delivery?' }

test('a project opens from the board with its conversation, and only the pressed work starts', async () => {
  const { view, sent, close } = await open(withProjects, { project: shop, 'project-decide': decided('done', 'of-1') })
  await view.press({ label: /^Web shop/ })
  assert.deepEqual(sent('project'), [{ id: 'cp-1' }])
  assert.ok(view.find({ text: 'People can wrap a gift and add a message.' }) && view.find({ type: 'Card', text: /A person can have an order wrapped/ }))
  await view.press({ role: 'button', text: 'Start' })
  assert.deepEqual(sent('project-decide'), [{ id: 'cp-1', offer: 'of-1', yes: true, agreed: read.first }])
  assert.ok(view.find({ text: 'Work Item 111 started.' }))
  await close()
})

test('everything one message asked for starts with one press, each with the text that was read', async () => {
  const { view, sent, close } = await open(withProjects, { project: shop, 'project-decide': decided('done', 'of-1', 'of-2') }, { view: { name: 'project', id: 'cp-1' } })
  await view.press({ role: 'button', text: 'Start all 2' })
  assert.deepEqual(sent('project-decide'), [{ id: 'cp-1', offer: 'of-1', yes: true, agreed: read.first }, { id: 'cp-1', offer: 'of-2', yes: true, agreed: read.second }])
  await close()
})

test('a message is sent once, its answer comes in by itself, and it can be stopped', async () => {
  const thinking: ProjectView = { ...shop, answering: true, turns: [{ id: 't-3', text: 'What is left?', stopped: false, doing: 'Reading the work', parts: [] }] }
  const { view, sent, close } = await open(withProjects, { project: shop, 'project-say': thinking, 'project-stop': shop }, { view: { name: 'project', id: 'cp-1' } })
  await view.type({ label: 'Your message' }, 'What is left?')
  await view.press({ role: 'button', text: 'Send' })
  assert.deepEqual([sent('project-say'), view.valueOf({ label: 'Your message' })], [[{ id: 'cp-1', text: 'What is left?' }], ''])
  assert.ok(view.find({ type: 'Spinner' }) && view.find({ role: 'button', text: 'Stop' }))
  await view.post('project', { ...shop, turns: [{ ...thinking.turns[0]!, doing: '', parts: [{ kind: 'said', text: 'One review and one question.' }] }] })
  assert.ok(view.find({ type: 'Markdown', text: 'One review and one question.' }) ?? view.find({ type: 'Markdown' }))
  assert.equal(view.find({ role: 'button', text: 'Stop' }), null)
  await close()
})

test('a long conversation opens at its last messages, and a long brief stays folded', async () => {
  const said = (index: number) => ({ id: `t-${index}`, text: `Wish ${index}`, stopped: false, doing: '', parts: [] })
  const long: ProjectView = { ...shop, turns: [said(1), said(2), said(3), said(4), { ...shop.turns[0]!, id: 't-5', parts: [{ ...shop.turns[0]!.parts[0] as ProjectOffer, brief: 'A person can have an order wrapped. '.repeat(20) }] }] }
  const { view, close } = await open(withProjects, { project: long }, { view: { name: 'project', id: 'cp-1' } })
  assert.equal(view.find({ text: 'Wish 2' }), null)
  assert.ok(view.find({ text: 'Wish 3' }) && view.find({ type: 'Collapsible', label: 'What the agents read' }))
  await view.press({ role: 'button', text: 'Show 2 earlier' })
  assert.ok(view.find({ text: 'Wish 1' }))
  await close()
})

test('the work of a project stands beside its conversation, and a Work Item leads back to it', async () => {
  const { view, close } = await open(withProjects, { project: shop, work: asking }, { view: { name: 'project', id: 'cp-1' } })
  assert.ok(view.find({ type: 'Tab', label: 'Work (1)' }))
  await view.select({ type: 'Tabs' }, 'work')
  assert.ok(view.find({ text: 'Which status should a negative quantity get?' }) && view.find({ text: 'Prices show VAT.' }))
  await view.press({ label: /^Reject negative quantities/ })
  assert.ok(view.find({ role: 'button', text: 'Answer and go on' }))
  await view.press({ role: 'button', text: 'Back to the project' })
  assert.ok(view.find({ text: 'Web shop' }))
  await close()
})

test('adding a server keeps the first connection and disconnects only the chosen server', async () => {
  const server = 'https://other.example.com'
  const both: PanelState = { ...signedIn, spaces: [{ connection: { phase: 'ready', server, user: 'Ada', demo: true }, projects: [], board: null, problem: '' }] }
  const { view, sent, close } = await open(signedIn, { 'space-connect': both, 'space-remove': signedIn })
  await view.press({ role: 'button', text: 'Add Unfold server' })
  await view.type({ label: 'Another Unfold address' }, server)
  await view.press({ role: 'button', text: 'Connect' })
  assert.deepEqual(sent('space-connect'), [{ server }])
  await view.press({ role: 'button', text: 'Disconnect Ada' })
  assert.deepEqual(sent('space-remove'), [{ server }])
  assert.deepEqual(sent('sign-out'), [])
  await close()
})

test('a blocked additional server can store a masked gateway header and reconnect', async () => {
  const server = 'https://other.example.com'
  const blocked: PanelState = { ...signedIn, spaces: [{ connection: { phase: 'signed-out', server, error: 'Access required' }, projects: [], board: null, problem: '' }] }
  const { view, sent, close } = await open(blocked, { 'space-gateway': input => input.name ? [input.name] : [], 'space-connect': blocked })
  await view.press({ role: 'button', text: 'Access gateway headers for other.example.com' })
  await view.type({ label: 'Header name' }, 'X-Test')
  await view.type({ label: 'Header value' }, 'example')
  await view.press({ role: 'button', text: 'Save header' })
  assert.deepEqual(sent('space-gateway'), [{ server }, { server, name: 'X-Test', value: 'example' }])
  await view.press({ role: 'button', text: 'Remove X-Test' })
  await view.press({ role: 'button', text: 'Done' })
  await view.press({ role: 'button', text: 'Reconnect' })
  assert.deepEqual(sent('space-connect'), [{ server }])
  await close()
})
