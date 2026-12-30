/** One shape per model: a model here has no name, because next month it is another one. */
export const MODEL_SHAPES = [
  'M20 3a17 17 0 1 1 0 34 17 17 0 0 1 0-34z',
  'M4 4h32v32H4z',
  'M20 3 38 36H2z',
  'M20 1 26 14 39 20 26 26 20 39 14 26 1 20 14 14z',
  'M20 2 38 20 20 38 2 20z',
  'M12 3h16l10 17-10 17H12L2 20z',
] as const;

/** The number of earlier models that have results when the page opens. */
export const EARLIER_MODELS = 2;

/** The number of earlier models the row of results has room for. */
export const RESULTS_SHOWN = 5;

export const shapeOf = (model: number): string =>
  MODEL_SHAPES[model % MODEL_SHAPES.length] ?? MODEL_SHAPES[0];

/** The name of the month that is `ahead` months after `from`, in the words of a language. */
export const monthName = (from: Date, ahead: number, language: string): string => {
  const name = new Intl.DateTimeFormat(language, { month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + ahead, 1)),
  );
  return name.charAt(0).toLocaleUpperCase(language) + name.slice(1);
};
