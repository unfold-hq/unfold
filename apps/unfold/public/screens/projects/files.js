import { escape } from '../../core/dom.js';
import { contextAccept, contextSize } from '../../core/context-files.js';
import { field, iconButton, row, rows, stack } from '../../components/index.js';

const most = 10;

/** The files of a project, a row each to download, with a button that takes one off for whoever may. */
export const fileRows = (project, { mayEdit = false } = {}) => project.files.map(({ id, name, bytes, addedBy, onDemand }) => row({
  title: name, icon: 'file', href: `/api/client-projects/${encodeURIComponent(project.id)}/files/${encodeURIComponent(id)}`, meta: [onDemand ? 'On request' : 'Every start', escape(`${contextSize(bytes)} · ${addedBy}`)],
  controls: mayEdit ? iconButton({ icon: 'x', label: `Remove ${name}`, size: 'sm', action: 'project-file-remove', data: { file: id, name } }) : '',
}));

/** The files of a project with a place to add some. */
export function projectFiles(project, { mayEdit = false, uploading = false } = {}) {
  return stack([
    rows(fileRows(project, { mayEdit }), { label: 'Files', framed: true, empty: 'No files yet.' }),
    mayEdit ? field({ id: 'project-reference', label: 'Add files on request', type: 'file', disabled: uploading, hint: 'People can download these files. Agents only get them when someone attaches them.', attrs: { multiple: true } }) : '',
    mayEdit ? field({ id: 'project-file', label: 'Attach to every start', type: 'file', accept: contextAccept, disabled: uploading, hint: `A domain model, terms, a design. At most ${most} files of 5 MiB; the same name replaces the file.`, attrs: { multiple: true } }) : '',
  ]);
}
