import { state, onForget, disconnect } from '../core/state.js';
import { api } from '../core/api.js';
import { escape, renderHtml, notify } from '../core/dom.js';
import { button, callout, disclosure, skeleton } from '../core/ui.js';
import { agentHostConnectionAddress, agentsWindowLink, extensionViewLink, openVsxListing } from '../core/vscode.js';
import { icon } from '../core/icons.js';
import { failureCallout, failureOf } from '../core/failure.js';
import { shell, underConnections } from '../shell.js';

const view = { error: null, agentHost: undefined, copying: false, manualAddress: '' };
onForget(() => Object.assign(view, { error: null, agentHost: undefined, copying: false, manualAddress: '' }));

function manualSteps() {
  const shown = view.manualAddress ? `<div class="field vscode-connect-address"><label class="field-label" for="vscode-connect-address">Address with your connection token</label><input id="vscode-connect-address" class="mono" type="text" readonly autocomplete="off" spellcheck="false" value="${escape(view.manualAddress)}" aria-describedby="vscode-connect-address-hint"><span class="field-hint" id="vscode-connect-address-hint">Your browser did not allow copying. Select the address and copy it yourself.</span></div>` : '';
  const copy = button({ label: view.copying ? 'Copying…' : 'Copy address', icon: 'copy', variant: 'secondary', size: 'sm', action: 'agent-host-copy', busy: view.copying });
  return `<ol class="vscode-connect-steps"><li><p>${copy}</p><p class="meta">Each click creates a new personal connection token inside the address. Paste it only into VS Code.</p>${shown}</li><li><p>In VS Code, open the Agents window.</p></li><li><p>Run <strong>Sessions: Add Remote Agent Host…</strong> and paste the address.</p></li></ol>`;
}

const installSteps = `<p>Install it from <a href="${escape(extensionViewLink)}">the Extensions view in VS Code</a> and choose <strong>Switch to Pre-Release Version</strong>, or download it from <a href="${escape(openVsxListing)}" target="_blank" rel="noopener noreferrer">Open VSX</a> and run <strong>Extensions: Install from VSIX…</strong>. Uninstall an older Unfold extension, webgrip.unfold or unfold-hq.unfold, first.`;

function connectBody() {
  if (state.bootstrap?.user?.role === 'viewer') return callout({ tone: 'neutral', title: 'An operator account connects VS Code', body: '<p>Viewers can inspect sessions here in the browser. Ask an administrator for operator access to work from VS Code\'s Agents window.</p>' });
  if (!view.agentHost) return `${installSteps}</p><p>Then run <strong>Unfold: Connect to Workbench</strong> and enter <code>${escape(location.origin)}</code>.</p>`;
  const fallback = disclosure({ summary: 'No Unfold extension in VS Code?', body: `${installSteps} Then choose Connect VS Code again. Or add this workbench by hand:</p>${manualSteps()}` });
  return `<div class="vscode-connect"><a class="button primary" href="${escape(agentsWindowLink(location.origin))}">${icon('code')}<span class="button-label">Connect VS Code</span></a><p class="meta">Opens VS Code, adds this workbench to its Agents window and offers to open it. You need the Unfold extension, signed in to this workbench. Then start a session with New → Workspace ▾ → Unfold · &lt;repository&gt;.</p></div>${fallback}`;
}

function body() {
  if (view.error) return failureCallout({ title: 'Could not read how VS Code connects', failure: view.error, action: 'editors-retry' });
  return view.agentHost === undefined ? skeleton({ rows: 2 }) : connectBody();
}

function renderEditors() {
  const content = `<div class="settings-page connect-page"><section class="card settings-card" aria-labelledby="vscode-connect-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="vscode-connect-title">Connect VS Code</h2><p class="card-subtitle">You approve the sign-in once in your browser. You sign it out again under Connections.</p></div></header><div class="card-body">${body()}</div></section></div>`;
  renderHtml(shell(content, { ...underConnections('VS Code'), subtitle: 'Work with Unfold from VS Code.' }));
}

async function enterEditors() {
  disconnect(); state.session = null; state.view = 'editors';
  view.error = null;
  renderEditors();
  try { view.agentHost = await api('/api/agent-host'); }
  catch (error) { if (error.status === 404 || error.status === 403) view.agentHost = null; else if (error.status !== 401) view.error = failureOf(error); }
  if (state.view === 'editors') renderEditors();
}

async function copyAddress() {
  if (view.copying) return;
  view.copying = true; view.manualAddress = '';
  renderEditors();
  try {
    const issued = await api('/api/agent-host/tokens', { method: 'POST', body: JSON.stringify({ label: 'VS Code, added by hand' }) });
    const address = agentHostConnectionAddress(issued.address, issued.token);
    if (!address) throw new Error('This workbench did not return a WebSocket address.');
    try { await navigator.clipboard.writeText(address); notify('Address copied. Paste it into Sessions: Add Remote Agent Host… in VS Code\'s Agents window.'); }
    catch { view.manualAddress = address; notify('The browser did not allow copying. Select the address shown instead.', true); }
  } catch (error) { notify(error.message, true); }
  finally {
    view.copying = false;
    if (state.view === 'editors') renderEditors();
  }
}

/** VS Code (`#settings/editors`): connects it to its Agents window, by the extension or by an address added by hand. */
export default {
  id: 'editors',
  match: hash => hash === 'settings/editors' ? {} : null,
  enter: enterEditors,
  render: renderEditors,
  actions: { 'agent-host-copy': copyAddress, 'editors-retry': enterEditors },
};
