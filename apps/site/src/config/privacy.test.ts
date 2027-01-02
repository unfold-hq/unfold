import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { en } from '../i18n/en.ts';
import { nl } from '../i18n/nl.ts';
import { routePath } from '../i18n/routes.ts';
import { COUNT_RETENTION_MONTHS, SOURCES, STEPS } from './counts.ts';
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

  test('says what is counted, for how long, and how to be left out, in both locales', () => {
    const steps: Record<(typeof STEPS)[number], [english: string, dutch: string]> = {
      give: ['gave work away', 'werk weggaf'],
      drawing: ['used the drawing', 'de tekening gebruikte'],
      film: ['started the film', 'de film startte'],
      demo: ['opened the demo', 'de demo opende'],
      download: ['downloaded the app', 'de app downloadde'],
    };
    for (const [index, dict] of [en, nl].entries()) {
      const text = dict.privacy.sections
        .flatMap((section) => [...(section.items ?? []), section.text])
        .join(' ');
      for (const fact of [
        ...STEPS.map((step) => steps[step][index] ?? ''),
        'LinkedIn',
        'Google',
        'Global Privacy Control',
        'Do Not Track',
        String(COUNT_RETENTION_MONTHS),
      ])
        assert.ok(text.includes(fact), `privacy statement lacks ${fact}`);
    }
    assert.ok(SOURCES.includes('linkedin') && SOURCES.includes('google'));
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

describe('the privacy statement of the phone app', () => {
  test('names who answers for it and where to complain, in both locales', () => {
    for (const [name, { desktopPrivacy }] of Object.entries({ en, nl })) {
      const contact = desktopPrivacy.sections.at(-1)?.text?.join(' ') ?? '';
      for (const fact of [
        CONTROLLER.name,
        CONTROLLER.person,
        CONTROLLER.city,
        CONTROLLER.kvk,
        CONTROLLER.email,
        'Autoriteit Persoonsgegevens',
      ])
        assert.ok(contact.includes(fact), `${name} statement of the app lacks ${fact}`);
    }
  });

  test('has a route of its own, because the Worker of the downloads has everything under /desktop/', () => {
    assert.equal(routePath('desktopPrivacy', 'en'), '/desktop/privacy');
    assert.match(wrangler, /^ {2}\{ pattern = "unfoldhq\.dev\/desktop\/privacy\*", /m);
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

  test('keeps request logging off so neither the form nor the counter leaves an address in logs', () => {
    assert.match(wrangler, /\[observability\.logs\]\ninvocation_logs = false/);
  });

  test('runs the retention job every day', () => {
    assert.match(wrangler, /^crons = \["\d+ \d+ \* \* \*"\]$/m);
  });
});

test('mobile privacy distinguishes local pairing from optional Android sign-in', () => {
  for (const { desktopPrivacy } of [en, nl]) {
    assert.match(desktopPrivacy.intro, /Android/);
    const section = desktopPrivacy.sections.find(({ title }) => title.includes('Android'));
    assert.match(section?.text?.join(' ') ?? '', /HTTPS/);
  }
});
