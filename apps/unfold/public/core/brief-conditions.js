const heading = /^#{1,6}\s*(.+)$/;
const boldLine = /^\*\*([^*]+)\*\*:?$/;
const namesConditions = /^(?:acceptance|done when|definition of done|verification|acceptatie|klaar als|klaar wanneer|definitie van klaar|verificatie)/i;
const listItem = /^\s*(?:[-*+•]|\\-|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.+)$/;
const bareTitle = /^(acceptance criteria|acceptatiecriteria)$/i;
const separateBox = /^\s*[-*+]\s+\\\[[ xX]\\\]\s*$/;
const plainTitle = /^([^:]{1,40}):$/;
const doneSentence = /^(?:done when|klaar als|klaar wanneer)[\s:]+(.{3,})$/i;
const capital = text => `${text[0].toUpperCase()}${text.slice(1)}`;

function saidDone(lines) {
  const conditions = lines.flatMap(line => doneSentence.exec(line.trim())?.[1] ?? []).map(capital);
  return { text: lines.filter(line => !doneSentence.test(line.trim())).join('\n').replace(/\n{3,}/g, '\n\n').trim(), conditions };
}

function sectionEnd(lines, start) {
  const title = lines[start].trim();
  const [bold, plain] = [boldLine.test(title), plainTitle.test(title) || bareTitle.test(title)];
  const listed = plain ? lines.findIndex((line, index) => index > start && listItem.test(line)) : -1;
  const next = lines.findIndex((line, index) => {
    if (index <= start || !line.trim()) return false;
    if (/^(?:\*\s*){3,}$/.test(line.trim())) return true;
    if (/^#{1,6}\s/.test(line.trim()) || ((bold || plain) && boldLine.test(line.trim()))) return true;
    return plain && index > listed && !listItem.test(line) && !/^\s/.test(line);
  });
  return next < 0 ? lines.length : next;
}

/**
 * The brief of a Work Item and the acceptance conditions it lists: the list items under the first heading that names
 * acceptance, done-when, the definition of done or verification, in English or Dutch. A line that is
 * bold from start to end counts as a heading, and so does a short line that names them and ends in a colon. The text
 * leaves that section out when it holds nothing but the list. Without such a heading, a line that begins with "Done
 * when" or its Dutch counterpart is a condition, and leaves the text as well.
 * @param {string} text Markdown.
 * @returns {{ text: string, conditions: string[] }}
 */
export function briefOf(text) {
  const source = String(text ?? '').trim();
  const lines = source.split('\n');
  const titleOf = line => (heading.exec(line.trim()) ?? boldLine.exec(line.trim()) ?? plainTitle.exec(line.trim()) ?? bareTitle.exec(line.trim()))?.[1].trim() ?? '';
  const start = lines.findIndex(line => namesConditions.test(titleOf(line)));
  if (start < 0) return lines.some(line => doneSentence.test(line.trim())) ? saidDone(lines) : { text: source, conditions: [] };
  const end = sectionEnd(lines, start);
  const section = lines.slice(start + 1, end).filter(line => line.trim());
  const conditions = [];
  let consumed = 0;
  for (const [index, line] of section.entries()) {
    if (separateBox.test(line)) {
      const next = section[index + 1]?.trim();
      if (next && !listItem.test(next) && !boldLine.test(next) && !plainTitle.test(next)) {
        conditions.push(next);
        consumed += 2;
      }
    } else {
      const item = listItem.exec(line);
      if (item) {
        conditions.push(item[1].trim());
        consumed++;
      }
    }
  }
  if (consumed < section.length || !conditions.length) return { text: source, conditions };
  return { text: [lines.slice(0, start), lines.slice(end)].map(part => part.join('\n').trim()).filter(Boolean).join('\n\n'), conditions };
}
