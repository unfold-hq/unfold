/** What the film shows, in order; the copy per language lives in the dictionaries under `film.chapters`. */
export const FILM_CHAPTERS = [
  { id: 'stories', demo: 'refine/rf-0000000de300' },
  { id: 'agents', demo: 'agents/team' },
  { id: 'run', demo: 'practice' },
  { id: 'correct', demo: 'work/102' },
  { id: 'answer', demo: 'work/111' },
  { id: 'review', demo: 'work/105' },
  { id: 'results', demo: 'agents/results' },
] as const;

export type FilmChapterId = (typeof FILM_CHAPTERS)[number]['id'];
