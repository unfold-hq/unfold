interface Chapter {
  element: HTMLElement;
  start: number;
  end: number;
}

/** Keeps the chapters beside the film in step with it, and lets the button on the film and each chapter start it; it never starts by itself. */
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

  const button = film.querySelector<HTMLButtonElement>('[data-film-play]');
  if (button) {
    button.hidden = false;
    video.controls = false;
    button.addEventListener('click', () => {
      video.controls = true;
      video.focus();
      void video.play().catch(() => undefined);
    });
    video.addEventListener(
      'play',
      () => {
        button.hidden = true;
        video.controls = true;
      },
      { once: true },
    );
  }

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
}
