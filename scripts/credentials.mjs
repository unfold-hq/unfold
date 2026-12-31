export const CREDENTIALS = 'docs/operations/credentials.md';
export const CREDENTIAL_FIELDS = ['For', 'Without it', 'Issued by', 'Who can replace it', 'Ends', 'Set it', 'Check it'];

export function credentials(page) {
  return page.split(/^### /m).slice(1).flatMap(section => {
    const name = section.match(/^`([A-Z0-9_]+)`/)?.[1];
    if (!name) return [];
    return [{ name, fields: Object.fromEntries([...section.matchAll(/^- \*\*([^*]+):\*\* (.+)$/gm)].map(([, field, value]) => [field, value.trim()])) }];
  });
}

export function credentialExpiries(page, file = CREDENTIALS) {
  return credentials(page).flatMap(({ name, fields }) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(fields.Ends)) return [{ file, date: fields.Ends, what: `the secret \`${name}\` ends` }];
    return fields.Ends === 'unknown' ? [{ file, what: `the end date of the secret \`${name}\` is not on record` }] : [];
  });
}
