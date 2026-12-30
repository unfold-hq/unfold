import { state } from '../core/state.js';
import { api, unauthorized, uploadRefusal } from '../core/api.js';
import { renderHtml, notify, announce } from '../core/dom.js';
import { openSections } from '../core/folds.js';
import { plural } from '../core/format.js';
import { render } from '../core/navigation.js';
import { finishLadder } from '../cards/card-model.js';
import { assetUrl, forgetThemes, tokenTypes } from '../cards/themes.js';
import { generateArt, maxRetries } from '../cards/art-generator.js';
import { artPresets } from '../cards/skins/forge/forge-model.js';
import { designerPage } from '../screens/designer/page.js';
import { artKindOf } from '../screens/designer/theme.js';
import { shell } from '../shell.js';
import '../cards/unfold-card.js';

const blankTheme = () => ({ schemaVersion: 1, id: '', name: '', extends: 'forge', tokens: {}, frame: 'classic', foilPattern: null, art: null, world: null, setSymbol: null, cardBack: null, soundBank: null });
const maxVideoSeconds = 15;
const designer = {
  catalog: null, loading: false, error: '', pick: '', base: null, draft: blankTheme(), assets: {}, shaderCode: '', prompt: '', finish: 'foil',
  card: null, cardId: '', cardError: '', busy: '', versions: [], log: [], message: '', artKind: undefined,
};
let previewTimer = 0;
const sampleCards = new Map();

const isAdmin = () => state.bootstrap?.user?.role === 'admin';
const skins = () => designer.catalog?.skins ?? [];
const skinRules = id => skins().find(skin => skin.id === id) ?? null;
const editable = () => Boolean(designer.catalog?.canEdit) && designer.base?.source !== 'directory';

/** A deterministic sample card for the preview: a demo card, so it shows no spend and no model calls, released long enough ago to reach `finish`. */
export function sampleCard(finish, now = Date.now()) {
  const key = `${finish}`;
  if (sampleCards.has(key)) return sampleCards.get(key);
  const step = finishLadder.find(entry => entry.key === finish) ?? finishLadder[0];
  const days = step.days + 2;
  const at = new Date(now - days * 86_400_000).toISOString();
  const merged = new Date(now - (days + 1) * 86_400_000).toISOString();
  const card = {
    workItemId: 'sample', title: 'Show the delivery window on the order summary', externalRef: 'SAMPLE-1', url: '', team: 'delivery',
    target: { forge: 'forgejo', owner: 'acme', repo: 'webshop' }, style: { skin: 'forge', theme: null }, state: 'merged', finish: 'matte', grade: null, condition: null,
    steward: { name: 'Sam K.', source: 'merged_by' }, roster: [{ name: 'Sam K.', roles: ['merger'] }], roles: [{ role: 'builder', writes: true, runs: 2 }, { role: 'reviewer', writes: false, runs: 1 }],
    plays: [{ number: 12, url: '', state: 'merged', shiftId: null, branch: '', headSha: '', mergeCommitSha: '', mergedAt: merged, mergedBy: 'Sam K.', closedAt: null, additions: 42, deletions: 7, changedFiles: 3, ci: null, reviews: [], deployments: [{ environment: 'production', firstDeployedAt: at, sha: '', url: '' }] }],
    totals: { costStatus: 'not_reported', usageComplete: null, runs: 3, failedRuns: 0, rounds: 1, shifts: 1 },
    events: [], deployments: [], release: { at, source: 'deploy', environment: 'production' }, demo: true,
  };
  sampleCards.set(key, card);
  return card;
}

/** The theme document the designer would save: format v1 keys only, with fields the chosen skin does not draw left out. */
export function themeDocument(draft, rules) {
  const tokens = Object.fromEntries(Object.entries(draft.tokens ?? {}).filter(([name]) => rules?.themeTokens?.includes(name)));
  const theme = rules?.theme ?? rules ?? {};
  return {
    schemaVersion: 1, id: draft.id, name: draft.name, extends: draft.extends, tokens,
    frame: theme.frames?.length ? draft.frame ?? null : null,
    foilPattern: theme.foilPatterns?.length ? draft.foilPattern ?? null : null,
    art: theme.art?.length ? draft.art ?? null : null,
    world: theme.worlds?.length ? draft.world ?? null : null,
    setSymbol: theme.setSymbol ? draft.setSymbol ?? null : null,
    cardBack: theme.cardBack ? draft.cardBack ?? null : null,
    soundBank: null,
  };
}

function rulesOf(id) {
  const skin = skinRules(id);
  return skin ? { themeTokens: skin.themeTokens, theme: { frames: skin.frames, foilPatterns: skin.foilPatterns, artPresets: skin.artPresets, art: skin.art, worlds: skin.worlds ?? [], setSymbol: skin.setSymbol, cardBack: skin.cardBack } } : null;
}

function previewTheme() {
  const theme = themeDocument(designer.draft, rulesOf(designer.draft.extends));
  const art = theme.art?.shader && designer.shaderCode ? { shader: theme.art.shader, code: designer.shaderCode } : theme.art;
  return { ...theme, id: theme.id || 'draft', name: theme.name || 'Draft', art, assets: designer.assets };
}

function currentCard() { return designer.card ?? sampleCard(designer.finish); }

function preview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    const element = document.querySelector('unfold-card.designer-card');
    if (!element) return;
    element.theme = previewTheme();
    if (element.card !== currentCard()) element.card = currentCard();
  }, 60);
}

async function uploadAsset(purpose, file) {
  const response = await fetch(`/api/card-assets?purpose=${encodeURIComponent(purpose)}`, { method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream', 'X-Unfold-Request': '1' }, credentials: 'same-origin' });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) unauthorized();
    throw new Error(uploadRefusal(response.status, data, 'The file could not be uploaded.'));
  }
  designer.assets[data.id] = { purpose: data.purpose, mediaType: data.mediaType, bytes: data.bytes };
  return data;
}

function videoSeconds(file) {
  return new Promise(resolve => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(file);
    const done = value => { URL.revokeObjectURL(url); resolve(value); };
    video.preload = 'metadata';
    video.addEventListener('loadedmetadata', () => done(video.duration), { once: true });
    video.addEventListener('error', () => done(null), { once: true });
    video.src = url;
  });
}

async function loadCatalog() {
  designer.loading = true;
  try {
    designer.catalog = await api('/api/card-themes');
    designer.error = '';
  } catch (error) {
    designer.error = error.message;
  } finally {
    designer.loading = false;
  }
}

async function loadDesigner() {
  await loadCatalog();
  if (state.view === 'designer') render();
}

async function openTheme(id) {
  if (!id) {
    designer.pick = '';
    designer.base = null;
    designer.draft = blankTheme();
    designer.artKind = undefined;
    designer.assets = {};
    designer.shaderCode = '';
    designer.versions = [];
    designer.message = '';
    render();
    preview();
    return;
  }
  const theme = await api(`/api/card-themes/${encodeURIComponent(id)}`);
  await useTheme(theme);
  designer.versions = theme.source === 'store' ? (await api(`/api/card-themes/${encodeURIComponent(id)}/versions`)).versions : [];
  render();
  preview();
}

async function useTheme(theme) {
  designer.pick = theme.id;
  designer.base = theme;
  designer.assets = { ...(theme.assets ?? {}) };
  designer.draft = { ...blankTheme(), ...themeDocument(theme, rulesOf(theme.extends)), frame: theme.frame ?? 'classic' };
  designer.artKind = undefined;
  designer.shaderCode = theme.art?.shader ? await fetch(assetUrl(theme.art.shader), { credentials: 'same-origin' }).then(response => (response.ok ? response.text() : ''), () => '') : '';
  designer.message = '';
}

const openFolds = () => new Set([...openSections(), ...(artKindOf(designer) === 'shader' || designer.log.length ? ['designer-shader-art'] : [])]);

function markup() {
  const id = designer.draft.extends, rules = rulesOf(id);
  return designerPage(designer, {
    skins: skins(), skin: skinRules(id), rules: rules?.theme, editable: editable(), json: designer.catalog ? JSON.stringify(themeDocument(designer.draft, rules), null, 2) : '',
    clipSeconds: maxVideoSeconds, retries: maxRetries, folds: openFolds(),
  });
}

function hydrate(previous) {
  const slot = document.querySelector('unfold-card.designer-card');
  if (!slot) return;
  let element = slot;
  if (previous && previous !== slot) { slot.replaceWith(previous); element = previous; }
  element.theme = previewTheme();
  if (element.card !== currentCard()) element.card = currentCard();
}

function renderDesigner() {
  const previous = document.querySelector('unfold-card.designer-card');
  renderHtml(shell(markup(), { title: 'Card designer', subtitle: 'How Run cards look for a project or a client.' }));
  hydrate(previous);
}

function setArt(kind) {
  const draft = designer.draft;
  if (!kind) draft.art = null;
  else if (kind === 'preset') draft.art = { preset: draft.art?.preset ?? artPresets[0].key };
  else if (kind === 'media') draft.art = draft.art?.media ? draft.art : null;
  else if (kind === 'shader') draft.art = draft.art?.shader ? draft.art : null;
  designer.artKind = kind;
}

function field(element) {
  const name = element.dataset.designerField;
  const draft = designer.draft;
  const value = element.value;
  if (name === 'name') draft.name = value;
  else if (name === 'id') draft.id = value.trim().toLowerCase();
  else if (name === 'prompt') { designer.prompt = value; return; }
  else if (name === 'shaderCode') { designer.shaderCode = value; return; }
  else if (name === 'extends') { draft.extends = value; render(); }
  else if (name === 'frame') draft.frame = value;
  else if (name === 'foilPattern') draft.foilPattern = value || null;
  else if (name === 'artKind') { setArt(value); render(); }
  else if (name === 'artPreset') draft.art = { preset: value };
  else if (name === 'world') draft.world = value || null;
  preview();
}

function token(element) {
  const name = element.dataset.designerToken;
  designer.draft.tokens[name] = tokenTypes[name] === 'length' ? `${Math.max(0, Math.min(32, Math.round(Number(element.value))))}px` : element.value.toLowerCase();
  const echo = element.parentElement?.querySelector('output');
  if (echo) echo.textContent = designer.draft.tokens[name];
  preview();
}

async function file(element) {
  const slot = element.dataset.designerFile;
  const chosen = element.files?.[0];
  if (!chosen) return;
  const limits = designer.catalog?.limits?.assets ?? {};
  try {
    if (slot === 'art' && chosen.type.startsWith('video/')) {
      const seconds = await videoSeconds(chosen);
      if (seconds === null) throw new Error('This browser cannot read the video. Use an MP4 (H.264) or WebM clip.');
      if (seconds > maxVideoSeconds) throw new Error(`The clip is ${Math.round(seconds)} seconds long. Use a loop of at most ${maxVideoSeconds} seconds.`);
    }
    const limit = limits[chosen.type];
    if (limit && chosen.size > limit) throw new Error(`The file is larger than ${Math.round(limit / 1024 / 1024 * 10) / 10} MiB.`);
    designer.busy = 'upload';
    const asset = await uploadAsset(slot, chosen);
    if (slot === 'art') designer.draft.art = { media: asset.id };
    else if (slot === 'symbol') designer.draft.setSymbol = asset.id;
    else designer.draft.cardBack = asset.id;
    designer.message = `${chosen.name} uploaded. Save the theme to keep it.`;
  } catch (error) {
    designer.message = error.message;
    notify(error.message, true);
  } finally {
    designer.busy = '';
  }
  render();
  preview();
}

async function save() {
  const theme = themeDocument(designer.draft, rulesOf(designer.draft.extends));
  if (!theme.id) throw new Error('Give the theme an id first: lowercase letters, digits and dashes.');
  if (!theme.name.trim()) throw new Error('Give the theme a name first.');
  designer.busy = 'save';
  render();
  try {
    const saved = await api(`/api/card-themes/${encodeURIComponent(theme.id)}`, { method: 'PUT', body: JSON.stringify({ theme, baseVersion: designer.base?.version ?? 0 }) });
    forgetThemes();
    await useTheme(saved);
    designer.catalog = await api('/api/card-themes');
    designer.versions = (await api(`/api/card-themes/${encodeURIComponent(saved.id)}/versions`)).versions;
    designer.message = `Saved version ${saved.version} of ${saved.name}.`;
    announce(designer.message);
  } catch (error) {
    designer.message = error.message;
    throw error;
  } finally {
    designer.busy = '';
    render();
    preview();
  }
}

async function compileAndUse(code) {
  const { compileArt } = await import('../cards/skins/forge/art-compiler.js');
  const result = compileArt(code);
  if (!result.ok) return result;
  const asset = await uploadAsset('shader', new Blob([code], { type: 'application/octet-stream' }));
  designer.shaderCode = code;
  designer.draft.art = { shader: asset.id };
  designer.artKind = 'shader';
  return result;
}

async function compile() {
  designer.busy = 'compile';
  render();
  try {
    const result = await compileAndUse(designer.shaderCode);
    designer.log = [{ attempt: 1, ok: result.ok, log: result.ok ? '' : result.log }];
    designer.message = result.ok ? 'The shader compiled and paints the art window. Save the theme to keep it.' : 'The shader did not compile. The log is above the code.';
  } catch (error) {
    designer.message = error.message;
    notify(error.message, true);
  } finally {
    designer.busy = '';
    render();
    preview();
  }
}

async function generate() {
  const prompt = designer.prompt.trim();
  if (prompt.length < 3) throw new Error('Describe the picture first.');
  designer.busy = 'generate';
  designer.log = [];
  designer.message = 'Asking the model for a shader…';
  render();
  try {
    const { compileArt } = await import('../cards/skins/forge/art-compiler.js');
    const result = await generateArt({
      prompt,
      request: input => api('/api/card-art/generate', { method: 'POST', body: JSON.stringify(input) }),
      compile: compileArt,
      onAttempt: step => { designer.log.push(step); render(); },
    });
    designer.shaderCode = result.code;
    if (result.ok) {
      await compileAndUse(result.code);
      designer.message = `New art in ${plural(result.attempts, 'attempt')}. Save the theme to keep it.`;
    } else designer.message = `The model’s shader still did not compile after ${plural(result.attempts, 'attempt')}. The card keeps its previous art; the last code is in the editor to fix by hand.`;
    announce(designer.message);
  } catch (error) {
    designer.message = error.message;
    notify(error.message, true);
  } finally {
    designer.busy = '';
    render();
    preview();
  }
}

/** The card designer (`#settings/card-designer`): a live forge preview of a theme on a sample or real card, its frame, foil, art, tokens, set symbol and card back, uploads, generated or pasted shader art, saved versions, and the Ploeg config that assigns it. Administrators edit; everyone else previews. */
export default {
  id: 'designer',
  match: hash => (hash === 'settings/card-designer' ? {} : null),
  load: loadDesigner,
  render: renderDesigner,
  actions: {
    'designer-reload': () => loadDesigner(),
    'designer-save': () => save(),
    'designer-delete': async () => {
      const id = designer.base?.id;
      if (!id || !globalThis.confirm?.(`Delete the theme ${id}? Cards that name it draw their skin without a theme.`)) return;
      await api(`/api/card-themes/${encodeURIComponent(id)}`, { method: 'DELETE' });
      forgetThemes();
      designer.catalog = await api('/api/card-themes');
      await openTheme('');
      designer.message = `Deleted ${id}.`;
      render();
    },
    'designer-finish': element => { designer.finish = element.dataset.id; render(); preview(); },
    'designer-sample': () => { designer.card = null; designer.cardError = ''; render(); preview(); },
    'designer-token-reset': element => { delete designer.draft.tokens[element.dataset.token]; render(); preview(); },
    'designer-remove': element => {
      const slot = element.dataset.slot;
      if (slot === 'art') { designer.draft.art = null; designer.artKind = 'media'; }
      else if (slot === 'symbol') designer.draft.setSymbol = null;
      else designer.draft.cardBack = null;
      render();
      preview();
    },
    'designer-version': async element => {
      const theme = await api(`/api/card-themes/${encodeURIComponent(designer.base.id)}/versions/${encodeURIComponent(element.dataset.version)}`);
      const current = designer.base;
      await useTheme({ ...theme, version: current.version, updatedAt: current.updatedAt, updatedBy: current.updatedBy });
      designer.message = `Version ${theme.version} is loaded. Save to make it the current version.`;
      render();
      preview();
    },
    'designer-generate': () => generate(),
    'designer-compile': () => compile(),
  },
  forms: {
    'designer-card': async data => {
      const id = String(data.id ?? '').trim();
      designer.cardId = id;
      if (!/^[1-9][0-9]{0,19}$/.test(id)) { designer.cardError = 'Enter a Work Item number.'; render(); return; }
      try {
        const card = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/card`);
        designer.card = card.card ?? card;
        designer.cardError = '';
      } catch (error) {
        designer.cardError = error.status === 404 ? 'Ploeg has no card for that Work Item.' : error.message;
      }
      render();
      preview();
    },
  },
  inputs: { '[data-designer-field]': field, '[data-designer-token]': token },
  changes: { '[data-designer-pick]': element => { void openTheme(element.value).catch(error => notify(error.message, true)); }, '[data-designer-file]': element => { void file(element); } },
};
