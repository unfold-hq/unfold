import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { en } from '../i18n/en.ts';
import { nl } from '../i18n/nl.ts';
import { CONTROLLER, PRIVACY_VERSION, SIGNUP_RETENTION_MONTHS } from './site.ts';

const wrangler = readFileSync(new URL('../../wrangler.toml', import.meta.url), 'utf8');

describe('the privacy statement', () => {
  test('names the controller, the retention period and the contact in both locales', () => {
    for (const [name, dict] of Object.entries({ en, nl })) {
      const text = dict.privacy.sections.map((section) => section.text).join(' ');
      for (const fact of [
        CONTROLLER.person,
        CONTROLLER.city,
        CONTROLLER.kvk,
        CONTROLLER.email,
        String(SIGNUP_RETENTION_MONTHS),
      ])
        assert.ok(text.includes(fact), `${name} privacy statement lacks ${fact}`);
    }
  });

  test('shows the version that sign-ups record', () => {
    const date = new Date(`${PRIVACY_VERSION}T00:00:00Z`);
    const longDate = (locale: string) =>
      date.toLocaleDateString(locale, {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      });
    assert.ok(en.privacy.version.includes(longDate('en-GB')), en.privacy.version);
    assert.ok(nl.privacy.version.includes(longDate('nl-NL')), nl.privacy.version);
  });
});

describe('wrangler.toml', () => {
  test('runs the Worker first only for /api/* and the film, and binds the assets and the sign-up database', () => {
    assert.match(wrangler, /^main = "src\/worker\/index\.ts"$/m);
    assert.match(wrangler, /^binding = "ASSETS"$/m);
    assert.match(wrangler, /^run_worker_first = \["\/api\/\*", "\/media\/unfold-film\*"\]$/m);
    assert.match(wrangler, /^binding = "SIGNUPS"$/m);
    assert.match(wrangler, /^database_id = "[^"]+"$/m);
  });

  test('keeps request logging off so the form never stores an address in logs', () => {
    assert.match(wrangler, /\[observability\.logs\]\ninvocation_logs = false/);
  });

  test('runs the retention job every day', () => {
    assert.match(wrangler, /^crons = \["\d+ \d+ \* \* \*"\]$/m);
  });
});
