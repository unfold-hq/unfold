import { assert, mockHost, mount, test } from 'orca/testing'
import type { PanelState, Preview, Requests } from './contract.ts'
import * as panel from './panel.tsx'
import { approving, asking, board, myTurn, reviewable, signedIn, signedOut, startForm } from './samples.ts'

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
  assert.ok(view.find({ text: /^Add example\/order-service to Orca/ }))
  await close()
})

test('work starts with the project of this workspace filled in, and then shows that work', async () => {
  const { view, sent, close } = await open(signedIn, { 'start-form': startForm, 'start-preview': { ...agreement, confirm: 'Start' }, confirm: { said: 'Started.', id: '105' }, work: reviewable })
  await view.press({ role: 'button', text: 'Start work' })
  await view.type({ label: 'What must be done' }, 'Round half cents')
  await view.type({ label: 'Brief' }, 'Done when the rounding test passes.')
  await view.press({ role: 'button', text: 'Review and start' })
  assert.deepEqual(sent('start-preview'), [{ project: 'cp-1', repository: 'example/order-service', team: '', agent: '', title: 'Round half cents', brief: 'Done when the rounding test passes.' }])
  await view.press({ role: 'button', text: 'Start' })
  assert.deepEqual(sent('work'), [{ id: '105' }])
  assert.ok(view.find({ text: 'Round half-cent totals consistently' }))
  await close()
})

test('work opened from Unfold shows here, and the person\'s own agent starts only after its first message was read', async () => {
  const { view, sent, close } = await open(signedIn, { work: asking, 'open-workspace': { said: 'Showing agent/cart-quantities.' }, 'agent-preview': { ...agreement, message: 'Start claude on agent/cart-quantities with this as its first message?', confirm: 'Start claude' }, confirm: { said: 'Started claude on agent/cart-quantities.', id: '' } })
  await view.post('state', { ...signedIn, asked: { view: 'work', id: '109', at: 1 } })
  assert.ok(view.find({ text: asking.title }))
  await view.press({ role: 'button', text: 'Open as workspace' })
  assert.deepEqual(sent('open-workspace'), [{ id: '109' }])
  await view.press({ role: 'button', text: 'Open with my agent' })
  assert.deepEqual([sent('agent-preview'), sent('confirm')], [[{ id: '109' }], []])
  assert.ok(view.find({ text: /as its first message/ }))
  await view.press({ role: 'button', text: 'Start claude' })
  assert.deepEqual(sent('confirm'), [{ token: 't-1' }])
  await close()
})

test('a command shows the form, and what Unfold says shows at once', async () => {
  const { view, close } = await open(signedIn, { 'start-form': startForm })
  await view.post('state', { ...signedIn, board: { ...board, here: board.groups[1]!.rows[0]! } })
  assert.ok(view.find({ text: 'This workspace' }))
  await view.post('state', { ...signedIn, asked: { view: 'start', id: '', at: 1 } })
  assert.ok(view.find({ label: 'Brief' }))
  await close()
})

test('a step of the person starts their agent only after they could read its task', async () => {
  const { view, sent, close } = await open(signedIn, { work: myTurn, take: { ...agreement, message: 'Start claude on agent/vat-per-line?', firstMessage: 'Show VAT per line.\n\nPush the branch.', confirm: 'Start claude' }, confirm: { said: 'Opened agent/vat-per-line and started claude.', id: '' } }, { view: { name: 'work', id: '112' } })
  assert.equal(view.find({ role: 'button', text: 'Open with my agent' }), null)
  await view.press({ role: 'button', text: 'Take it' })
  assert.deepEqual([sent('take'), sent('confirm')], [[{ id: '112' }], []])
  assert.ok(view.find({ text: 'Show VAT per line.' }) && view.find({ text: 'Push the branch.' }))
  await view.press({ role: 'button', text: 'Start claude' })
  assert.deepEqual(sent('confirm'), [{ token: 't-1' }])
  await close()
})
