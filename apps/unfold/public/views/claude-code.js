import { state, disconnect } from '../core/state.js';
import { escape, renderHtml } from '../core/dom.js';
import { button, card } from '../core/ui.js';
import { shell, underConnections } from '../shell.js';

const install = '/plugin marketplace add https://github.com/unfold-hq/unfold.git\n/plugin install unfold@unfold';
const block = text => `<pre class="mono" data-private><code>${escape(text)}</code></pre>${button({ label: 'Copy', icon: 'copy', size: 'sm', action: 'linked-session-copy', data: { text } })}`;

/** The steps that connect a person's Claude Code to this workbench, with the workbench address filled in. The plugin signs in through the browser, so nobody pastes a token. */
export function setupSteps(origin) {
  return `<ol class="linked-setup-steps">
    <li><p>Add this to <code>~/.claude/settings.json</code>:</p>${block(JSON.stringify({ env: { UNFOLD_URL: origin } }, null, 2))}</li>
    <li><p>Run this in Claude Code:</p>${block(install)}</li>
    <li><p>Start a session. Your browser opens; check the code and choose <strong>Approve</strong>.</p></li>
  </ol>`;
}

function renderClaudeCode() {
  const setup = card({ id: 'claude-code-setup', title: 'Connect Claude Code', subtitle: 'You approve the sign-in once in your browser. Unfold never holds your Claude sign-in.', icon: 'terminal', body: setupSteps(location.origin) });
  renderHtml(shell(`<div class="settings-page connect-page">${setup}<p class="meta">Your sessions then show under <a href="#settings/agent-sessions">Agent sessions</a>, next to the Work Items they are about.</p></div>`, { ...underConnections('Claude Code'), subtitle: 'See your own Claude Code sessions in Unfold, and hand work to agents from them.' }));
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
