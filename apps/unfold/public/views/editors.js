import { state, onForget, disconnect } from '../core/state.js';
import { api } from '../core/api.js';
import { escape, notify } from '../core/dom.js';
import { button, callout, card, copyLine, disclosure, guidedSteps, note, stack } from '../components/index.js';
import { agentHostConnectionAddress, agentsWindowLink, extensionViewLink, openVsxListing } from '../core/vscode.js';
import { failureOf } from '../core/failure.js';
import { underConnections } from '../shell.js';
import { notReadYet, renderSettings } from './settings-page.js';

const view = { error: null, agentHost: undefined, copying: false, manualAddress: '', byHand: false };
onForget(() => Object.assign(view, { error: null, agentHost: undefined, copying: false, manualAddress: '', byHand: false }));

function manualSteps() {
  const copy = button({ label: view.copying ? 'Copying…' : 'Copy address', icon: 'copy', size: 'sm', action: 'agent-host-copy', busy: view.copying });
  const shown = view.manualAddress ? copyLine({ label: 'Address with your connection token', text: view.manualAddress }) : '';
  return guidedSteps([
    { title: 'Copy the address', body: [copy, note({ text: 'Each click creates a new personal connection token inside the address. Paste it only into VS Code.' }), shown] },
    { title: 'Open the Agents window in VS Code' },
    { title: 'Add the address', body: '<p>Run <strong>Sessions: Add Remote Agent Host…</strong> and paste it.</p>' },
  ], { all: true });
}

const install = `Install it from <a href="${escape(extensionViewLink)}">the Extensions view in VS Code</a> and choose <strong>Switch to Pre-Release Version</strong>, or download it from <a href="${escape(openVsxListing)}" target="_blank" rel="noopener noreferrer">Open VSX</a> and run <strong>Extensions: Install from VSIX…</strong>. Uninstall an older Unfold extension, webgrip.unfold or unfold-hq.unfold, first.`;

function connectBody() {
  if (!view.agentHost) return stack([`<p>${install}</p>`, `<p>Then run <strong>Unfold: Connect to Workbench</strong> and enter <code>${escape(location.origin)}</code>.</p>`]);
  return stack([
    `<div><a class="button primary" href="${escape(agentsWindowLink(location.origin))}"><span class="button-label">Connect VS Code</span></a></div>`,
    '<p>Opens VS Code, adds this workbench to its Agents window and offers to open it. You need the Unfold extension, signed in to this workbench. Then start a session with New → Workspace ▾ → Unfold · &lt;repository&gt;.</p>',
    disclosure({ id: 'vscode-by-hand', open: view.byHand, summary: 'No Unfold extension in VS Code?', body: `<p>${install} Then choose Connect VS Code again. Or add this workbench by hand:</p>${manualSteps()}` }),
  ]);
}

function content() {
  if (view.error || view.agentHost === undefined) return notReadYet({ error: view.error, title: 'Could not read how VS Code connects', retry: 'editors-retry' });
  if (state.bootstrap?.user?.role === 'viewer') return callout({ title: 'An operator account connects VS Code', body: '<p>Viewers can inspect sessions here in the browser. Ask an administrator for operator access to work from VS Code’s Agents window.</p>' });
  return card({ id: 'vscode-connect', title: 'Connect VS Code', subtitle: 'You approve the sign-in once in your browser. You sign it out again under Connections.', body: connectBody() });
}

function renderEditors() {
  renderSettings(content(), { ...underConnections('VS Code'), subtitle: 'Work with Unfold from VS Code.' });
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
  Object.assign(view, { copying: true, manualAddress: '', byHand: true });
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
