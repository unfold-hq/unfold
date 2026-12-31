import { defineCheck } from 'orca/testing'
import { approving, asking, myTurn, nothingWaits, onIt, outOfReach, ownDraft, password, reviewable, runningHere, signedIn, signedOut, startForm, startingHere } from './samples.ts'

export default defineCheck({
  'signed out': { requests: { state: signedOut } },
  'waiting for approval': { requests: { state: approving } },
  'sign in with a password': { requests: { state: password } },
  'two servers': { requests: { state: { ...signedIn, spaces: [{ connection: { phase: 'ready', server: 'https://other.example.com', user: 'Ada', demo: true }, projects: [{ id: 'second', name: 'Shop', waiting: 0 }], board: null, problem: '' }] } } },
  board: { requests: { state: signedIn } },
  'nothing waits': { requests: { state: nothingWaits } },
  'out of reach': { requests: { state: outOfReach } },
  'a question': { requests: { state: signedIn, work: asking }, persisted: { plugin: { view: { name: 'work', id: '109' } } } },
  'ready for review': { requests: { state: signedIn, work: reviewable }, persisted: { plugin: { view: { name: 'work', id: '105' } } } },
  'a step for this computer': { requests: { state: signedIn, work: myTurn }, persisted: { plugin: { view: { name: 'work', id: '112' } } } },
  'a step that starts here': { requests: { state: signedIn, work: startingHere }, persisted: { plugin: { view: { name: 'work', id: '112' } } } },
  'a step that runs here': { requests: { state: signedIn, work: runningHere }, persisted: { plugin: { view: { name: 'work', id: '112' } } } },
  'work of your own': { requests: { state: signedIn, work: onIt }, persisted: { plugin: { view: { name: 'work', id: '115' } } } },
  'start work': { requests: { state: signedIn, 'start-form': startForm }, persisted: { plugin: { view: { name: 'start' } } } },
  'start work of your own': { requests: { state: signedIn, 'start-form': startForm }, persisted: { plugin: { view: { name: 'start' }, draft: ownDraft } } },
  'start work without agents': { requests: { state: signedIn, 'start-form': { ...startForm, problem: 'No repository is ready for agents yet.' } }, persisted: { plugin: { view: { name: 'start' } } } },
})
