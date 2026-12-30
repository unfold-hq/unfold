/**
 * Splits a unified diff into files with their added and removed line counts and numbered lines. Each line is
 * `{ kind: 'hunk' | 'add' | 'del' | 'context' | 'note', text, old, new }`; header lines (`diff --git`, `index`,
 * `---`, `+++`) name the file and are not repeated as lines. A `GIT binary patch` payload becomes one note line.
 * @param {string} text
 * @returns {{ path: string, added: number, removed: number, lines: { kind: string, text: string, old: number|null, new: number|null }[] }[]}
 */
export function parseDiff(text) {
  const files = [];
  let file = null;
  let inHunk = false;
  let oldLine = 0;
  let newLine = 0;
  let binary = false;
  const lines = String(text ?? '').split('\n');
  if (lines.at(-1) === '') lines.pop();
  const begin = path => { file = { path, added: 0, removed: 0, lines: [] }; files.push(file); inHunk = false; binary = false; };
  for (const line of lines) {
    if (line.startsWith('diff --git ')) { begin(/ b\/(.+)$/.exec(line)?.[1] ?? line.slice(11)); continue; }
    if (binary) continue;
    if (!file) begin('');
    if (line === 'GIT binary patch') { binary = true; file.lines.push({ kind: 'note', text: 'Binary file changed; its contents are not shown.', old: null, new: null }); continue; }
    if (line.startsWith('@@')) {
      const range = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
      if (range) { oldLine = Number(range[1]); newLine = Number(range[2]); }
      inHunk = true;
      file.lines.push({ kind: 'hunk', text: line, old: null, new: null });
      continue;
    }
    if (!inHunk) {
      if (line.startsWith('+++ ')) { const path = line.slice(4).replace(/^b\//, ''); if (path !== '/dev/null') file.path = path; }
      else if (line.startsWith('--- ')) { const path = line.slice(4).replace(/^a\//, ''); if (!file.path && path !== '/dev/null') file.path = path; }
      else if (!line.startsWith('index ') && line.trim()) file.lines.push({ kind: 'note', text: line, old: null, new: null });
      continue;
    }
    if (line.startsWith('+')) { file.added += 1; file.lines.push({ kind: 'add', text: line, old: null, new: newLine++ }); }
    else if (line.startsWith('-')) { file.removed += 1; file.lines.push({ kind: 'del', text: line, old: oldLine++, new: null }); }
    else if (line.startsWith('\\')) file.lines.push({ kind: 'note', text: line, old: null, new: null });
    else file.lines.push({ kind: 'context', text: line, old: oldLine++, new: newLine++ });
  }
  return files;
}
