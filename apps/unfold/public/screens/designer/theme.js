import { escape } from '../../core/dom.js';
import { assetUrl, frameLabels, tokenLabels, tokenTypes } from '../../cards/themes.js';
import { artPresets, foilPatterns } from '../../cards/skins/forge/forge-model.js';
import { worldKinds } from '../../cards/skins/forge/world/rules.js';
import { button, callout, choices, cluster, columns, copyLine, field, filePick, fileText, note, row, rows, section, stack, thumbnail } from '../../core/ui.js';

const tokenDefaults = { '--gc-accent': '#5b8cff', '--gc-surface': '#141a1e', '--gc-radius': '12px', '--forge-frame': '#3b4a63', '--forge-accent': '#cfd8da', '--forge-back': '#2f6fd0' };
const generatorConfig = '"cardThemes": {\n  "ai": {\n    "baseUrl": "https://litellm.example/v1",\n    "model": "claude-sonnet",\n    "keyEnv": "UNFOLD_CARD_ART_KEY"\n  }\n}';

const longHex = value => /^#[0-9a-fA-F]{3}$/.test(value) ? `#${[...value.slice(1)].map(digit => digit + digit).join('')}` : value;
const asChoices = entries => entries.map(entry => ({ value: entry.key, label: entry.label }));

/** Which kind of art the draft uses, or the kind that the person chose and still has to fill in. */
export const artKindOf = ({ artKind, draft }) => artKind ?? (draft.art?.preset ? 'preset' : draft.art?.shader ? 'shader' : draft.art?.media ? 'media' : '');

function setting(name, options) {
  return field({ id: `designer-${name}`, data: { designerField: name }, ...options });
}

function upload({ slot, label, accept, hint, current, assets, editable }) {
  const id = `designer-file-${slot}`, asset = assets[current];
  return field({
    id, label, hint,
    control: ({ describedBy }) => cluster([
      current ? thumbnail(asset?.mediaType?.startsWith('image/') ? { src: assetUrl(current) } : {}) : '',
      filePick({ id, label: current ? 'Choose another file' : 'Choose a file', accept, disabled: !editable, describedBy, data: { designerFile: slot } }),
      current && editable ? button({ label: 'Remove', variant: 'ghost', action: 'designer-remove', data: { slot } }) : '',
    ], { gap: 'sm' }),
  });
}

/** What the theme is called and which skin it dresses. */
export function identityPart({ draft, base }, { skins, editable }) {
  return section({
    id: 'designer-theme', title: 'Name and skin',
    body: stack([
      columns([
        setting('name', { label: 'Name', value: draft.name, maxlength: 80, placeholder: 'Acme 2026', disabled: !editable }),
        setting('id', { label: 'Theme id', value: draft.id, maxlength: 64, placeholder: 'acme', pattern: '[a-z0-9][a-z0-9-]*', disabled: Boolean(base) || !editable, hint: 'What a repository’s card style names. Lowercase letters, digits and dashes.' }),
      ], { min: 'sm' }),
      setting('extends', { label: 'Skin', type: 'select', value: draft.extends, width: 'md', disabled: !editable, options: skins.map(skin => ({ value: skin.id, label: skin.name })) }),
    ], { gap: 'lg' }),
  });
}

/** How the card itself is drawn: its frame, foil and the picture in its window. */
export function lookPart(designer, { skin, rules, editable, clipSeconds }) {
  const { draft, assets } = designer;
  if (!rules?.frames?.length) return note({ text: `${skin?.name ?? 'This skin'} is drawn with the colours below. Frames, foil and art belong to the forge skin.` });
  const kind = artKindOf(designer), disabled = !editable;
  const kinds = [{ value: '', label: 'Per card, picked from the Work Item' }, { value: 'preset', label: 'A preset' }, ...(rules.art.includes('media') ? [{ value: 'media', label: 'An uploaded image or video' }] : []), ...(rules.art.includes('shader') ? [{ value: 'shader', label: 'A shader' }] : [])];
  const chosen = {
    preset: () => setting('artPreset', { label: 'Art preset', type: 'select', value: draft.art?.preset, disabled, options: asChoices(artPresets.filter(entry => rules.artPresets.includes(entry.key))) }),
    media: () => upload({ slot: 'art', label: 'Image or video', accept: 'image/png,image/jpeg,image/webp,video/mp4,video/webm', current: draft.art?.media, assets, editable, hint: `PNG, JPEG or WebP up to 2 MiB and 4096 px, or an MP4 or WebM clip up to 8 MiB and ${clipSeconds} seconds. It plays muted, on a loop.` }),
    shader: () => note({ text: draft.art?.shader ? 'Your shader paints the art window.' : 'Write or generate one under Shader art.' }),
  }[kind];
  return section({
    id: 'designer-look', title: 'Frame, foil and art',
    body: stack([
      choices({ name: 'designer-frame', legend: 'Frame', look: 'tiles', value: draft.frame ?? 'classic', disabled, data: { designerField: 'frame' }, options: rules.frames.map(frame => ({ value: frame, label: frameLabels[frame] ?? frame })) }),
      setting('foilPattern', { label: 'Foil pattern', type: 'select', value: draft.foilPattern ?? '', disabled, options: [{ value: '', label: 'Per card, picked from the Work Item' }, ...asChoices(foilPatterns.filter(pattern => rules.foilPatterns.includes(pattern.key)))], hint: 'A pack pull still overrides it. The finish a card earns decides how much of it the foil covers.' }),
      setting('artKind', { label: 'Art', type: 'select', value: kind, disabled, options: kinds }),
      chosen?.(),
      rules.worlds?.length ? setting('world', { label: 'Inner world', type: 'select', value: draft.world ?? '', disabled, options: [{ value: '', label: 'Off, show the art above' }, ...asChoices(worldKinds.filter(entry => rules.worlds.includes(entry.key)))], hint: 'A small 3D place that the card’s tilt moves, in place of the art. Its light follows the card’s days live and condition. People who hold a copy can decorate their own.' }) : '',
    ], { gap: 'lg' }),
  });
}

function token(name, { draft }, editable) {
  const id = `designer-token-${name.slice(2)}`, value = draft.tokens[name], set = typeof value === 'string', length = tokenTypes[name] === 'length';
  return field({
    id, label: tokenLabels[name] ?? name, disabled: !editable, data: { designerToken: name },
    ...(length ? { type: 'range', min: 0, max: 32, step: 1, value: parseInt(value ?? tokenDefaults[name], 10) } : { type: 'color', value: set ? longHex(value) : tokenDefaults[name] }),
    trail: `<output class="num" for="${id}">${escape(set ? value : 'Skin default')}</output>${set && editable ? button({ label: 'Reset', size: 'xs', variant: 'ghost', action: 'designer-token-reset', data: { token: name }, ariaLabel: `Reset ${tokenLabels[name] ?? name}` }) : ''}`,
  });
}

/** The colours and the corner that the skin reads from a theme. */
export function coloursPart(designer, { skin, editable }) {
  if (!skin?.themeTokens?.length) return '';
  return section({ id: 'designer-colours', title: 'Colours and shape', body: columns(skin.themeTokens.map(name => token(name, designer, editable)), { min: 'sm' }) });
}

/** The set symbol and the back of the card. */
export function picturesPart({ draft, assets }, { skin, editable }) {
  const uploads = [
    skin?.setSymbol ? upload({ slot: 'symbol', label: 'Set symbol', accept: '.svg,image/svg+xml', current: draft.setSymbol, assets, editable, hint: 'An SVG of shapes and paths, up to 32 KiB. Unfold refuses scripts, styles, links and text.' }) : '',
    skin?.cardBack ? upload({ slot: 'back', label: 'Card back', accept: 'image/png,image/jpeg,image/webp', current: draft.cardBack, assets, editable, hint: 'PNG, JPEG or WebP, up to 2 MiB. Portrait 63:88 fills the back best.' }) : '',
  ].filter(Boolean);
  return uploads.length ? section({ id: 'designer-pictures', title: 'Set symbol and back', body: columns(uploads) }) : '';
}

function generator({ catalog, prompt, busy }, { editable, retries }) {
  const art = catalog.art ?? {}, generating = busy === 'generate';
  if (art.demo) return callout({ title: 'Art generation is off in the demo', body: 'The demo never calls a model. Paste a shader below to try your own art.' });
  if (!art.configured) return callout({ title: 'Art generation is not set up', body: `<p>An administrator can let Unfold ask a model for art through an OpenAI-compatible endpoint, such as LiteLLM with a low-budget virtual key made for Unfold (never the master key). Add this to Unfold’s configuration and set the key in <code>UNFOLD_CARD_ART_KEY</code>:</p>${copyLine({ text: generatorConfig, multiline: true })}` });
  if (!editable) return '';
  return stack([
    setting('prompt', { label: 'Describe the picture', type: 'textarea', maxlength: 500, value: prompt, placeholder: 'A koi pond at night, lanterns reflecting, slow ripples', hint: `${art.model ? `${art.model} writes` : 'The model writes'} a GPU shader. This browser compiles it and sends compiler errors back, at most ${retries} times. The code only runs on the GPU.` }),
    cluster(button({ label: generating ? 'Generating…' : 'Generate art', action: 'designer-generate', busy: generating, icon: 'spark', disabled: Boolean(busy) && !generating })),
  ]);
}

const attempts = log => rows(log.map(step => row({
  title: `Attempt ${step.attempt} ${step.ok ? 'compiled' : 'did not compile'}`, icon: step.ok ? 'check' : 'x-circle', tone: step.ok ? 'success' : 'danger', extra: step.log ? fileText(escape(step.log.slice(0, 1200))) : '',
})), { label: 'Attempts', ordered: true, framed: true });

/** Art from a shader, that a model writes or the person pastes. It stays folded until the draft uses one. */
export function shaderPart(designer, { rules, editable, retries, open }) {
  if (!rules?.art?.includes('shader')) return '';
  const { busy, log, shaderCode } = designer;
  return section({
    id: 'designer-shader-art', title: 'Shader art', note: 'Art that moves, from a description or your own code', fold: true, open,
    body: stack([
      generator(designer, { editable, retries }),
      log.length ? attempts(log) : '',
      setting('shaderCode', { id: 'designer-shader', label: 'Shader code', type: 'textarea', rows: 10, spellcheck: false, disabled: !editable, attrs: { class: 'mono' }, value: shaderCode, placeholder: 'vec3 art_custom(vec2 uv, float t) { … }', hint: 'GLSL ES 3.0 that defines vec3 art_custom(vec2 uv, float t), with no uniforms, textures, directives or main. Up to 16 KiB.' }),
      editable ? cluster(button({ label: 'Compile and use', action: 'designer-compile', icon: 'check', busy: busy === 'compile', disabled: Boolean(busy) && busy !== 'compile' })) : '',
    ], { gap: 'lg' }),
  });
}
