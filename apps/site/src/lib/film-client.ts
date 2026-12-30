interface Chapter {
  element: HTMLElement;
  start: number;
  end: number;
}

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const sparing = () =>
  (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

/** Keeps the chapters beside the film in step with it, lets each one start its part, and starts the film once it is in view. */
export function directFilm(film: HTMLElement): void {
  const video = film.querySelector<HTMLVideoElement>('[data-film-video]');
  if (!video) return;
  const chapters: Chapter[] = [...film.querySelectorAll<HTMLElement>('[data-chapter]')].map(
    (element) => ({
      element,
      start: Number(element.dataset['start']),
      end: Number(element.dataset['end']),
    }),
  );

  const follow = () => {
    const now = video.currentTime;
    const current = chapters.findLast(({ start }) => now >= start) ?? chapters[0];
    for (const chapter of chapters) {
      const active = chapter === current;
      if (active !== 'current' in chapter.element.dataset) {
        if (active) chapter.element.dataset['current'] = '';
        else delete chapter.element.dataset['current'];
      }
      const played = active ? (now - chapter.start) / (chapter.end - chapter.start) : 0;
      chapter.element.style.setProperty('--played', String(Math.min(1, Math.max(0, played))));
    }
  };

  video.addEventListener('timeupdate', follow);
  video.addEventListener('seeked', follow);

  for (const chapter of chapters)
    chapter.element.querySelector('[data-chapter-play]')?.addEventListener('click', () => {
      const start = () => {
        video.currentTime = chapter.start + 0.05;
        follow();
      };
      if (video.readyState === 0) video.addEventListener('loadedmetadata', start, { once: true });
      else start();
      void video.play().catch(() => undefined);
    });

  if (calm() || sparing()) return;
  const inView = new IntersectionObserver(
    ([entry]) => {
      if (!entry?.isIntersecting) return;
      inView.disconnect();
      if (video.currentTime === 0) void video.play().catch(() => undefined);
    },
    { threshold: 0.5 },
  );
  inView.observe(video);
}
