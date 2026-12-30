import assert from 'node:assert/strict';
import test from 'node:test';
import { knownModels } from '../src/known-models.ts';
import { validatePloeg } from '../src/ploeg.ts';
import { application, login, request } from './api-support.ts';

const local = { names: ['local', 'openai/local-35b'], label: 'Local 35B', runsOn: 'GPU server', ownHardware: true };

test('a gateway model gets a name and a machine, and a name belongs to one model', () => {
  assert.deepEqual(knownModels([{ ...local, label: ' Local 35B ' }]), [local]);
  assert.throws(() => knownModels([local, { ...local, names: ['openai/local-35b'] }]), /names openai\/local-35b twice/);
  assert.throws(() => knownModels([{ ...local, ownHardware: undefined }]), /ownHardware/);
  assert.throws(() => knownModels([{ ...local, names: [] }]), /1 to 20 gateway names/);
  assert.throws(() => knownModels([{ ...local, label: '' }]), /label/);
  assert.throws(() => knownModels([{ ...local, price: 1 }]), /unknown field price/);
});

test('the configuration checks the models it lists', () => {
  const ploeg = { url: 'http://127.0.0.1:1', tokenEnv: 'UNFOLD_KNOWN_MODELS_TOKEN' };
  assert.deepEqual(validatePloeg({ ...ploeg, models: [local] }, 'live')!.models, [local]);
  assert.throws(() => validatePloeg({ ...ploeg, models: [{ names: ['local'] }] }, 'live'), /ploeg\.models/);
});

test('the browser hears the models with the bootstrap, and an empty list without them', async t => {
  for (const [models, expected] of [[[local], [local]], [undefined, []]] as const) {
    const server = await application('live', config => { config.ploeg = { url: 'http://127.0.0.1:1', tokenEnv: 'UNFOLD_KNOWN_MODELS_TOKEN', ...(models ? { models: [...models] } : {}) }; });
    t.after(server.close);
    const { cookie } = await login(server.url);
    assert.deepEqual((await request(server.url, '/api/bootstrap', { cookie })).body.knownModels, expected);
  }
});
