import type { SourceFile } from './refiner.ts';

/** A stretch of the prototype's code that goes along in one question about its steps, with the files in it. */
export type StepPart = { paths: string[]; text: string };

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

/** The code in which a person does something or hears something, in parts for one question each, and the files that go beyond the most parts. A kit of bare components, example data and styles hold no steps of the product. */
export function stepParts(files: SourceFile[], tagged: (path: string, text: string) => string): { parts: StepPart[]; beyond: string[] } {
  const parts: (StepPart & { room: number })[] = [];
  for (const file of files.filter(({ origin, kind, path }) => origin === 'prototype' && kind === 'text' && !withoutSteps.test(path))) {
    const code = file.content.toString('utf8');
    if (!step.test(code)) continue;
    for (const text of cutBetweenLines(code)) {
      const last = parts.at(-1);
      if (last && text.length <= last.room) { last.paths.push(file.path); last.text += `\n${tagged(file.path, text)}`; last.room -= text.length; }
      else parts.push({ paths: [file.path], text: tagged(file.path, text), room: partChars - text.length });
    }
  }
  return { parts: parts.slice(0, mostParts).map(({ paths, text }) => ({ paths: [...new Set(paths)], text })), beyond: [...new Set(parts.slice(mostParts).flatMap(({ paths }) => paths))] };
}
