/** The first JSON value in a model's reply: the whole reply, a fenced block, or the first balanced object after leading text, with any `<think>` block removed. `undefined` when none parses. */
export function replyObject(text: string): unknown {
  const body = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(body);
  const candidates = [body, fenced?.[1]?.trim() ?? ''];
  const start = body.indexOf('{');
  if (start >= 0) {
    let depth = 0, quoted = false, escaped = false;
    for (let index = start; index < body.length; index += 1) {
      const char = body[index];
      if (quoted) { if (escaped) escaped = false; else if (char === '\\') escaped = true; else if (char === '"') quoted = false; continue; }
      if (char === '"') quoted = true;
      else if (char === '{') depth += 1;
      else if (char === '}' && --depth === 0) { candidates.push(body.slice(start, index + 1)); break; }
    }
  }
  for (const candidate of candidates) { if (!candidate) continue; try { return JSON.parse(candidate); } catch { continue; } }
  return undefined;
}
