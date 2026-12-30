import { state, onForget } from '../core/state.js';
import { renderHtml } from '../core/dom.js';
import { openPage } from '../core/navigation.js';
import { insight } from '../core/insight.js';
import { prefs } from '../core/prefs.js';
import { agentWorks, practiceMarkup, practiceNext, practiceStart } from '../practice.js';
import { shell } from '../shell.js';
import { currentFacts, readForAnswers, readOwnFirstStep, readOwnTasks } from './help.js';
import { guideContext } from './walk.js';

const workMs = 2400;
const view = { round: practiceStart(), timer: 0 };
onForget(restart);

const shown = () => state.view === 'practice';

function restart() {
  clearTimeout(view.timer);
  view.round = practiceStart();
}

function render() {
  renderHtml(shell(practiceMarkup(view.round, { context: guideContext(), facts: currentFacts() }), { title: 'Practice', subtitle: 'One made-up task and three decisions. It takes about a minute.' }));
}

function happen(event) {
  const before = view.round;
  view.round = practiceNext(before, event, performance.now());
  if (view.round === before) return;
  if (event === 'give') insight.track('practice.started', { screen: 'practice' });
  if (event === 'merge') {
    prefs.set('practised', true);
    insight.track('practice.finished', { screen: 'practice', props: { seconds: view.round.seconds, caught: view.round.repaired } });
  }
  clearTimeout(view.timer);
  if (agentWorks(view.round)) view.timer = setTimeout(() => happen('ready'), workMs);
  if (!shown()) return;
  render();
  const heading = document.getElementById(view.round.sending ? 'practice-send-title' : 'practice-title');
  heading?.focus({ preventScroll: true });
  if (view.round.moment !== before.moment) window.scrollTo({ top: 0 });
}

/** The practice round (`#practice`): one made-up task from the hand-over to the decision, without an agent or any cost. */
export default {
  id: 'practice',
  match: hash => hash === 'practice' ? {} : null,
  enter: async () => {
    if (view.round.moment === 'done') restart();
    await openPage('practice');
    await Promise.all([readForAnswers(), readOwnTasks(), readOwnFirstStep()]);
    if (shown() && view.round.moment === 'done') render();
  },
  render,
  actions: { practice: control => happen(control.dataset.event) },
};
