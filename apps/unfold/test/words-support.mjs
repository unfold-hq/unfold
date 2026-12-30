const entities = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' };

/**
 * What a person reads on a page: its text on one line, without the elements that hold it, so that a test says what
 * stands there and in which order, and not how it is laid out.
 * @param {string} html
 * @returns {string}
 */
export const wordsOn = html => html.replace(/<[^>]*>/g, ' ').replace(/&(?:lt|gt|quot|#39|amp);/g, entity => entities[entity]).replace(/\s+/g, ' ').replace(/ ([.,?!:)”])/g, '$1').replace(/“ /g, '“').trim();
