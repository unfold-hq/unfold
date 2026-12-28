import type { SourceFile } from './refiner.ts';

/** A file of the prototype's code, or a stretch of one that is too long for one question. */
export type StepPiece = { path: string; text: string };

/** The pieces of the prototype's code that go along in one question about its steps, and their text together. */
export type StepPart = { pieces: StepPiece[]; text: string };

/** The most characters of code in one such question. */
export const partChars = 24_000;
const mostParts = 40;
const withoutSteps = /\.(?:md|txt|csv|json|ya?ml|toml|xml|svg|s?css|less|lock|sql|d\.ts)$|\.(?:test|spec|stories|config)\.[a-z]+$|(?:^|\/)(?:mocks?|fixtures|seeds?|tests?|__tests__|types?)(?:\/|\.[a-z]+$)|(?:^|\/)components\/ui\//i;
const step = /\bon[A-Z]\w*=|@(?:click|submit|change)|\bv-on:|\bon(?:click|submit|change)=|addEventListener|<button|<form|type=["']submit|\b(?:toast|alert|confirm|notify)\b|\b(?:create|add|delete|remove|save|send|update|import|export|upload|download|store|destroy)\w*\s*[(=:]/i;

const cutBetweenLines = (text: string): string[] => {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > partChars) {
    const line = rest.lastIndexOf('\n', partChars), at = line > partChars / 2 ? line + 1 : partChars;
    parts.push(rest.slice(0, at));
    rest = rest.slice(at);
  }
  return rest.trim() ? [...parts, rest] : parts;
};

type Tagged = (path: string, text: string) => string;

/** Puts pieces of code together, as many in one question as there is room for. */
export function inStepParts(pieces: StepPiece[], tagged: Tagged): StepPart[] {
  const parts: (StepPart & { room: number })[] = [];
  for (const piece of pieces) {
    const last = parts.at(-1), text = tagged(piece.path, piece.text);
    if (last && piece.text.length <= last.room) { last.pieces.push(piece); last.text += `\n${text}`; last.room -= piece.text.length; }
    else parts.push({ pieces: [piece], text, room: partChars - piece.text.length });
  }
  return parts.map(({ pieces, text }) => ({ pieces, text }));
}

/** The code in which a person does something or hears something, in parts for one question each, and the files that go beyond the most parts. A kit of bare components, example data and styles hold no steps of the product. */
export function stepParts(files: SourceFile[], tagged: Tagged): { parts: StepPart[]; beyond: string[] } {
  const code = files.filter(({ origin, kind, path }) => origin === 'prototype' && kind === 'text' && !withoutSteps.test(path)).map(({ path, content }) => ({ path, text: content.toString('utf8') })).filter(({ text }) => step.test(text));
  const parts = inStepParts(code.flatMap(({ path, text }) => cutBetweenLines(text).map(piece => ({ path, text: piece }))), tagged);
  return { parts: parts.slice(0, mostParts), beyond: [...new Set(parts.slice(mostParts).flatMap(({ pieces }) => pieces.map(({ path }) => path)))] };
}
