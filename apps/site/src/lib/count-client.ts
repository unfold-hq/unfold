import { COUNT_PATH, sourceOf, type Step } from '../config/counts.ts';

/** What a browser says about being followed and about who drives it. */
export interface Wishes {
  doNotTrack?: string | null;
  globalPrivacyControl?: boolean;
  webdriver?: boolean;
}

/** Whether this browser may be counted: not when it asks to be left alone, and not when a program drives it. */
export function mayCount({ doNotTrack, globalPrivacyControl, webdriver }: Wishes): boolean {
  return doNotTrack !== '1' && globalPrivacyControl !== true && webdriver !== true;
}

function send(fields: Record<string, string>): void {
  navigator.sendBeacon(COUNT_PATH, new URLSearchParams(fields));
}

function countPage(): void {
  const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  if (navigation?.type === 'reload' || navigation?.type === 'back_forward') return;
  const from = sourceOf(document.referrer, location.hostname);
  send({ page: location.pathname, ...(from ? { from } : {}) });
}

/** Tells the site's own Worker that a page was opened and which steps were taken on that page, each once, and never who did. */
export function countVisit(): void {
  if (!mayCount(navigator as Navigator & Wishes)) return;

  const taken = new Set<Step>();
  const step = (name: Step) => {
    if (taken.has(name)) return;
    taken.add(name);
    send({ step: name, page: location.pathname });
  };
  const on = (type: string, selector: string, name: Step) =>
    document.addEventListener(
      type,
      ({ target }) => {
        if (target instanceof Element && target.closest(selector)) step(name);
      },
      { capture: true },
    );

  if ('prerendering' in document && document.prerendering)
    document.addEventListener('prerenderingchange', countPage, { once: true });
  else countPage();
  on('change', '[data-give]', 'give');
  on('change', '[data-drawing]', 'drawing');
  on('click', '[data-drawing] button', 'drawing');
  on('play', '[data-film-video]', 'film');
  on('click', 'a[href^="/demo/"]', 'demo');
  on('click', 'a[data-download]', 'download');
}
