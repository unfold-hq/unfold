import { decimal } from './format.js';

/** The file types people can add to work: an archive or one document or image. Ploeg decides what it accepts. */
export const contextAccept = '.zip,.tar.gz,.tgz,.md,.txt,.json,.yaml,.yml,.pdf,.png,.jpg';

/** The largest file a person can add, in bytes; Unfold's server refuses anything larger. */
const contextLimit = 20 * 1024 * 1024;

/** A byte count as people read it: `512 B`, `1,5 KiB`, `20 MiB`. */
export function contextSize(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${decimal(bytes / 1024, 1)} KiB`;
  return `${decimal(bytes / 1024 / 1024, 1)} MiB`;
}

/** What is wrong with a file and its note before they are sent, by field. */
export function contextErrors(file, note) {
  const errors = {};
  if (!file || typeof file.size !== 'number' || !file.name) errors.file = 'Choose a file.';
  else if (file.size === 0) errors.file = 'The file is empty.';
  else if (file.size > contextLimit) errors.file = 'The file is larger than the 20 MiB upload limit.';
  else if (file.name.length > 200) errors.file = 'The file name is longer than 200 characters.';
  if (String(note ?? '').trim().length > 500) errors.note = 'Keep the note to at most 500 characters.';
  return errors;
}
