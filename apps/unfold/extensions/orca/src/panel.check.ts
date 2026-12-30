import { defineCheck } from 'orca/testing'
import { approving, asking, myTurn, nothingWaits, outOfReach, password, reviewable, signedIn, signedOut, startForm } from './samples.ts'

export default defineCheck({
  'signed out': { requests: { state: signedOut } },
  'waiting for approval': { requests: { state: approving } },
  'sign in with a password': { requests: { state: password } },
  board: { requests: { state: signedIn } },
  'nothing waits': { requests: { state: nothingWaits } },
  'out of reach': { requests: { state: outOfReach } },
  'a question': { requests: { state: signedIn, work: asking }, persisted: { plugin: { view: { name: 'work', id: '109' } } } },
  'ready for review': { requests: { state: signedIn, work: reviewable }, persisted: { plugin: { view: { name: 'work', id: '105' } } } },
  'a step of your own': { requests: { state: signedIn, work: myTurn }, persisted: { plugin: { view: { name: 'work', id: '112' } } } },
  'start work': { requests: { state: signedIn, 'start-form': startForm }, persisted: { plugin: { view: { name: 'start' } } } },
})
