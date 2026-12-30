import { stepsOf } from './model.mjs';
import { parseSource } from './sources.mjs';

export function readFlags({ registry }, files) {
  const { flags } = JSON.parse(files.file(parseSource(registry)));
  return new Map(
    Object.entries(flags).map(([name, { defaultVariant, variants, metadata }]) => [name, { name, title: metadata.title, on: variants[defaultVariant] === true }]),
  );
}

export function flagProblems(flags, processes) {
  const named = processes.flatMap(stepsOf).flatMap((step) => [...step.behind, ...step.changesWith].map((flag) => ({ step, flag })));
  const used = new Set(named.map(({ flag }) => flag));
  return [
    ...named.filter(({ flag }) => !flags.has(flag)).map(({ step, flag }) => `${step.id}: there is no flag ${flag}`),
    ...[...flags.keys()].filter((name) => !used.has(name)).map((name) => `flag ${name}: no step says what it changes. Add it to a step with behind or changes-with`),
  ];
}
