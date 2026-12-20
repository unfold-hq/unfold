import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const DELETE_TRAILER = 'DNS-Allow-Delete';

const withoutColour = text => text.replace(/\x1b\[[0-9;]*m/g, '');
const lines = text => withoutColour(text).split(/\r?\n/);

export const zonesCreated = preview => lines(preview).flatMap(line => {
  const match = line.match(/Ensuring zone "([^"]+)" exists/);
  return match ? [match[1]] : [];
});

export const deletedRecords = preview => lines(preview).flatMap(line => {
  const match = line.match(/^#\d+: - DELETE (\S+)/);
  return match ? [match[1]] : [];
});

export const corrections = preview => lines(preview).filter(line => /^#\d+: /.test(line)).length;

export const allowedDeletions = messages => new Set(lines(messages).flatMap(line => {
  const match = line.match(/^\s*([A-Za-z-]+):[ \t]*(\S+)[ \t]*$/);
  return match && match[1].toLowerCase() === DELETE_TRAILER.toLowerCase() ? [match[2]] : [];
}));

export function decide(preview, messages) {
  const zones = zonesCreated(preview);
  if (zones.length) {
    return { verdict: 'refuse', reasons: zones.map(zone => `the push would create the zone ${zone}; the token cannot see it, so the config names a zone it may not manage`) };
  }
  const allowed = allowedDeletions(messages);
  const unallowed = deletedRecords(preview).filter(name => !allowed.has(name));
  if (unallowed.length) {
    return { verdict: 'refuse', reasons: unallowed.map(name => `the push deletes ${name} and no commit being applied carries the trailer '${DELETE_TRAILER}: ${name}'`) };
  }
  if (!corrections(preview)) return { verdict: 'in-sync', reasons: [] };
  return { verdict: 'apply', reasons: [] };
}

function main([previewFile, messagesFile]) {
  if (!previewFile || !messagesFile) {
    console.error('usage: dns-apply-guard.mjs <preview-output> <commit-messages>');
    return 2;
  }
  const { verdict, reasons } = decide(readFileSync(previewFile, 'utf8'), readFileSync(messagesFile, 'utf8'));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `apply=${verdict === 'apply'}\n`);
  for (const reason of reasons) console.error(`refusing: ${reason}`);
  console.log(verdict === 'apply' ? 'the preview has corrections and the guard allows them' : verdict === 'in-sync' ? 'the zone already matches the config' : 'the zone stays as it is');
  return verdict === 'refuse' ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main(process.argv.slice(2));
