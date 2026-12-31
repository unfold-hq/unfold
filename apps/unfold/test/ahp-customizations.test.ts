import test from 'node:test';
import assert from 'node:assert/strict';
import { customizationRefusal, pluginRefusal, readOnlyRefusal, rootConfigRefusal } from '../src/ahp/customizations.ts';

test('the refusals: client control of MCP servers, and a plugin list in the root configuration', () => {
  for (const type of ['session/customizationToggled', 'session/mcpServerStartRequested', 'session/mcpServerStopRequested', 'session/mcpServerBackgroundRequested']) assert.equal(customizationRefusal(type), readOnlyRefusal);
  assert.equal(customizationRefusal('chat/turnStarted'), undefined);
  assert.equal(rootConfigRefusal({ customizations: [{ uri: 'file:///opt/plugins/x', displayName: 'x' }] }), pluginRefusal);
  assert.equal(rootConfigRefusal({ customizations: [] }), undefined, 'removing the last plugin is harmless');
  assert.equal(rootConfigRefusal({ trustedUris: ['file:///a'] }), undefined);
  assert.equal(rootConfigRefusal(undefined), undefined);
});
