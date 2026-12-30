import { state, disconnect } from '../core/state.js';
import { card, copyLine, guidedSteps, note } from '../components/index.js';
import { underConnections } from '../shell.js';
import { renderSettings } from './settings-page.js';

const install = '/plugin marketplace add https://github.com/unfold-hq/unfold.git\n/plugin install unfold@unfold';

/** The steps that connect a person's Claude Code to this workbench, with the workbench address filled in. The plugin signs in through the browser, so nobody pastes a token. */
export function setupSteps(origin) {
  const settings = JSON.stringify({ env: { UNFOLD_URL: origin } }, null, 2);
  return guidedSteps([
    { title: 'Tell Claude Code where Unfold is', body: ['<p>Add this to <code>~/.claude/settings.json</code>.</p>', copyLine({ label: 'Settings', text: settings, multiline: true })] },
    { title: 'Add the plugin', body: ['<p>Run this in Claude Code.</p>', copyLine({ label: 'Commands', text: install, multiline: true })] },
    { title: 'Start a session', body: '<p>Your browser opens. Check the code and choose <strong>Approve</strong>.</p>' },
  ], { all: true });
}

function renderClaudeCode() {
  const setup = card({ id: 'claude-code-setup', title: 'Connect Claude Code', subtitle: 'You approve the sign-in once in your browser. Unfold never holds your Claude sign-in.', body: setupSteps(location.origin) });
  const after = note({ icon: 'terminal', html: 'Your sessions then show under <a href="#settings/agent-sessions">Agent sessions</a>, next to the Work Items they are about.' });
  renderSettings([setup, after], { ...underConnections('Claude Code'), subtitle: 'See your own Claude Code sessions in Unfold, and hand work to agents from them.' });
}

function enterClaudeCode() {
  disconnect(); state.session = null; state.view = 'claude-code';
  renderClaudeCode();
}

/** Claude Code (`#settings/claude-code`): the steps that connect a person's own Claude Code. */
export default {
  id: 'claude-code',
  match: hash => hash === 'settings/claude-code' ? {} : null,
  enter: enterClaudeCode,
  render: renderClaudeCode,
};
