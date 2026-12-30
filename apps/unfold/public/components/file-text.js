import { escape } from '../core/dom.js';
import { html } from './markup.js';

/**
 * What a file says, for a person who opens it to read. A `<mark>` around the words somebody points to makes them stand
 * out.
 * @param {string} content HTML; the caller escapes the text of the file.
 * @returns {string}
 */
export const fileText = content => `<pre class="file-text" data-private>${html(content)}</pre>`;

/**
 * A picture out of a file, never wider than what it stands in.
 * @param {{ src: string, alt: string }} picture Both escaped.
 * @returns {string}
 */
export const filePicture = ({ src = '', alt = '' } = {}) => `<img class="file-picture" data-private src="${escape(src)}" alt="${escape(alt)}">`;
