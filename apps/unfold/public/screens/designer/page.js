import { escape } from '../../core/dom.js';
import { dateTime, plural } from '../../core/format.js';
import { finishLadder } from '../../cards/card-model.js';
import { button, callout, copyLine, disclosure, field, form, inView, note, page, row, rows, section, segmented, skeleton, stack, statusLine } from '../../core/ui.js';
import { coloursPart, identityPart, lookPart, picturesPart, shaderPart } from './theme.js';

const code = text => `<code>${text}</code>`;

function shown({ card, finish, cardId, cardError }) {
  return [
    '<unfold-card class="designer-card"></unfold-card>',
    note({ text: card ? `The card of Work Item #${card.workItemId}, with this theme.` : 'A sample card: illustrative, no model calls.' }),
    card ? '' : segmented({ label: 'Preview finish', action: 'designer-finish', items: finishLadder.map(step => ({ id: step.key, label: step.label, selected: finish === step.key })) }),
    form({
      name: 'designer-card', compact: true,
      fields: field({ id: 'designer-card-id', name: 'id', label: 'Preview a Work Item’s card', inputmode: 'numeric', value: cardId, placeholder: '117', error: cardError, trail: button({ label: 'Show', type: 'submit' }) }),
      actions: card ? button({ label: 'Back to the sample', variant: 'ghost', action: 'designer-sample' }) : '',
    }),
  ];
}

function savedAs(base) {
  if (!base) return 'Not saved yet.';
  if (base.source === 'directory') return 'From the mounted themes folder. Change its file to change it; you can still preview it here.';
  return `Version ${base.version} · saved by ${base.updatedBy} · ${dateTime(base.updatedAt)}`;
}

function picker({ catalog, pick, base }) {
  const { themes } = catalog;
  return field({
    id: 'designer-pick', label: 'Theme to edit', type: 'select', value: pick, width: 'md', data: { designerPick: true },
    options: [{ value: '', label: 'New theme' }, ...themes.map(theme => ({ value: theme.id, label: `${theme.name} · ${theme.id}${theme.source === 'directory' ? ' (folder)' : ''}` }))],
    hint: savedAs(base),
  });
}

function saving({ catalog, base, busy, message }, editable) {
  const buttons = !catalog.canEdit ? [] : [
    editable ? button({ label: base ? 'Save new version' : 'Save theme', variant: 'primary', action: 'designer-save', busy: busy === 'save', icon: 'check' }) : '',
    base?.source === 'store' ? button({ label: 'Delete theme', variant: 'danger-ghost', action: 'designer-delete', disabled: Boolean(busy) }) : '',
  ];
  return stack([`<div id="designer-message" role="status">${message ? note({ text: message }) : ''}</div>`, buttons.some(Boolean) ? `<div class="cluster">${buttons.join('')}</div>` : '']);
}

function versionsPart({ versions }) {
  if (!versions.length) return '';
  return section({
    id: 'designer-versions', title: 'Versions', count: versions.length, description: 'Opening a version loads it here. Save it to make it the current one.',
    body: rows(versions.map(entry => row({ title: `Version ${entry.version}`, meta: [escape(entry.savedBy), escape(dateTime(entry.savedAt))], controls: button({ label: 'Open', size: 'sm', variant: 'ghost', action: 'designer-version', data: { version: entry.version }, ariaLabel: `Open version ${entry.version}` }) })), { framed: true }),
  });
}

function usePart({ draft }, { json, folds }) {
  const style = `"cards": {\n  "rules": {\n    "repositories": {\n      "<owner>/<repository>": {\n        "style": { "skin": "${draft.extends}", "theme": "${draft.id || '<theme id>'}" }\n      }\n    }\n  }\n}`;
  return section({
    id: 'designer-use', title: 'Use it for a project', fold: true, open: folds.has('designer-use'), note: 'What to add to Unfold’s configuration',
    body: stack([
      `<p>Add this ${code('style')} to the repository under ${code('cards.rules.repositories')} in Unfold’s configuration and restart Unfold. Its Run cards then draw with this theme.</p>`,
      copyLine({ text: style, multiline: true }),
      disclosure({ id: 'designer-json', summary: 'Theme JSON (format v1)', plain: true, remembered: true, open: folds.has('designer-json'), body: stack([note({ html: `To manage themes as files, put this in the mounted themes folder (${code('cardThemes.directory')}).` }), copyLine({ text: json, multiline: true })]) }),
    ]),
  });
}

/**
 * The card designer: a card that stays in view beside what a theme can change about it.
 * @param {Record<string, any>} designer What the view keeps: the catalog, the draft and what is under way.
 * @param {{ skins?: object[], skin?: object|null, rules?: object|null, editable?: boolean, json?: string, clipSeconds?: number, retries?: number, folds?: Set<string> }} [options] `folds` holds the ids of the parts that stand open.
 */
export function designerPage(designer, { skins = [], skin, rules, editable = false, json = '', clipSeconds, retries, folds = new Set() } = {}) {
  const { catalog, error } = designer;
  if (!catalog) return page([error ? callout({ tone: 'danger', title: 'The card designer could not load', body: escape(error), actions: button({ label: 'Try again', action: 'designer-reload', size: 'sm' }) }) : skeleton({ rows: 4 })]);
  const refused = catalog.directory?.problems ?? [];
  return page([
    catalog.canEdit ? '' : statusLine({ icon: 'lock', text: 'Preview only.', detail: 'Administrators create and change card themes.' }),
    refused.length ? callout({ tone: 'attention', title: `Unfold refused ${plural(refused.length, 'file')} in the themes folder`, body: `<ul>${refused.map(problem => `<li>${code(escape(problem.file))}: ${escape(problem.message)}</li>`).join('')}</ul>` }) : '',
    inView({
      shown: shown(designer),
      body: [
        picker(designer),
        identityPart(designer, { skins, editable }),
        lookPart(designer, { skin, rules, editable, clipSeconds }),
        shaderPart(designer, { rules, editable, retries, open: folds.has('designer-shader-art') }),
        coloursPart(designer, { skin, editable }),
        picturesPart(designer, { skin, editable }),
        saving(designer, editable),
        versionsPart(designer),
        usePart(designer, { json, folds }),
      ],
    }),
  ]);
}
