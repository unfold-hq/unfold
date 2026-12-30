import { DEMO_REPLAY_PATH } from '../config/site.ts';
import { FILM_CHAPTERS, type FilmChapterId } from './film-chapters.ts';
import recording from './film.json' with { type: 'json' };

export interface FilmChapter {
  id: FilmChapterId;
  start: number;
  end: number;
  demoPath: string;
}

export const FILM = {
  version: recording.unfoldVersion,
  recordedAt: new Date(`${recording.recordedAt}T00:00:00Z`),
  seconds: recording.seconds,
  width: recording.width,
  height: recording.height,
} as const;

/** The chapters with the moments they start and end in the recorded film. */
export const CHAPTERS: readonly FilmChapter[] = FILM_CHAPTERS.map(({ id, demo }, index) => {
  const recorded = recording.chapters[index];
  if (recorded?.id !== id)
    throw new Error(
      `The film has no chapter "${id}" at place ${index + 1}. Run mise run site-film.`,
    );
  return {
    id,
    start: recorded.start,
    end: recording.chapters[index + 1]?.start ?? recording.seconds,
    demoPath: `${DEMO_REPLAY_PATH}#${demo}`,
  };
});
