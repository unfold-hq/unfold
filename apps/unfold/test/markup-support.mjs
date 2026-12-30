const entities = { lt: '<', gt: '>', quot: '"', amp: '&', '#39': "'", nbsp: ' ' };

/** What a person reads in the markup: no tags and no pictures, entities as their characters, runs of spaces as one. */
export const words = html => String(html).replace(/<svg.*?<\/svg>/gs, ' ').replace(/<[^>]+>/g, ' ').replace(/&(\w+|#39);/g, (all, name) => entities[name] ?? all).replace(/\s+/g, ' ').trim();

/** Every element of one tag as its own piece of markup, nested ones of the same tag included in their parent. */
export function elements(html, tag) {
  const found = [], edges = new RegExp(`<${tag}(?=[\\s>])|</${tag}>`, 'g');
  let depth = 0, start = 0;
  for (const edge of html.matchAll(edges)) {
    if (!edge[0].startsWith('</')) { if (!depth++) start = edge.index; continue; }
    if (!--depth) found.push(html.slice(start, edge.index + edge[0].length));
  }
  return found;
}

/** The element with this id, as its own piece of markup; empty when there is none. */
export function byId(html, id) {
  const at = html.indexOf(` id="${id}"`);
  if (at < 0) return '';
  const start = html.lastIndexOf('<', at);
  return elements(html.slice(start), html.slice(start).match(/^<([a-z0-9-]+)/)[1])[0] ?? '';
}
