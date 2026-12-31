/** Splits a title into its sentences, so that each one can start on its own line. */
export const sentencesOf = (text: string): string[] => text.split(/(?<=[.?!…]["”’]?)\s+/u);

/** Whether a title opens with a quotation mark, which then hangs outside the column. */
export const opensWithQuote = (text: string): boolean => /^["“‘]/u.test(text);
