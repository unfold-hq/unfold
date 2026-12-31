import { entryProblems } from './entries.mjs';
import { flagProblems } from './flags.mjs';
import { stepsOf } from './model.mjs';
import { sourceProblem } from './sources.mjs';

const flows = ['in sequence', 'alongside', 'on a schedule'];
const certainties = ['observed', 'implemented', 'documented', 'assumed'];
const limits = { parts: [1, 5], steps: [2, 7], titleWords: 7, textWords: 40, actorWords: 10 };

const wordsIn = (text) => text.split(/\s+/).filter(Boolean).length;
const within = (count, [low, high]) => count >= low && count <= high;

export function findProblems({ processes, actors, talks, entries, flags, config, repositories, files }) {
  const missing = (owner, sources) =>
    sources
      .map((source) => sourceProblem(source, repositories, files))
      .filter(Boolean)
      .map((problem) => `${owner}: ${problem}`);
  return [
    ...placementProblems(processes, config.groups.flatMap((group) => group.processes)),
    ...processes.flatMap((process) => [
      ...processProblems(process),
      ...missing(process.id, process.guides),
      ...process.parts.flatMap((part) => [...partProblems(part), ...part.steps.flatMap((step) => stepProblems(step, part, actors, missing))]),
    ]),
    ...[...actors.values()].flatMap((actor) => actorProblems(actor, missing)),
    ...connectionProblems(processes, actors, talks),
    ...entryProblems(entries, processes),
    ...flagProblems(flags, processes),
    ...findingProblems(config.standsOut, processes),
  ];
}

function placementProblems(processes, placed) {
  const known = processes.map((process) => process.id);
  return [
    ...known.filter((id) => placed.filter((other) => other === id).length !== 1).map((id) => `${id}: place it in exactly one group of the overview`),
    ...placed.filter((id) => !known.includes(id)).map((id) => `${id}: is in the overview but not in the model`),
  ];
}

function findingProblems(findings, processes) {
  const steps = new Set(processes.flatMap(stepsOf).map((step) => step.id));
  return findings.filter(({ step }) => !steps.has(step)).map(({ step }) => `process-map.json: a finding points at ${step}, which is not a step`);
}

function processProblems(process) {
  const anchors = stepsOf(process).map((step) => step.anchor);
  const repeated = anchors.filter((anchor, index) => anchors.indexOf(anchor) !== index);
  return [
    !process.begins && `${process.id}: say what it begins with`,
    !process.ends && `${process.id}: say what it ends with`,
    !flows.includes(process.flow) && `${process.id}: flow is one of ${flows.join(', ')}`,
    !/^\d{4}-\d{2}-\d{2}$/.test(process.checked ?? '') && `${process.id}: give the date it was checked`,
    !within(process.parts.length, limits.parts) && `${process.id}: has ${process.parts.length} parts, expected ${limits.parts.join(' to ')}`,
    ...repeated.map((anchor) => `${process.id}: step name ${anchor} is used twice`),
  ].filter(Boolean);
}

function partProblems(part) {
  const ids = part.steps.map((step) => step.id);
  return [
    !within(part.steps.length, limits.steps) && `${part.id}: has ${part.steps.length} steps, expected ${limits.steps.join(' to ')}`,
    !part.view && `${part.id}: has no drawing with the name ${part.id.replaceAll('.', '_')}`,
    ...part.arrows
      .filter((arrow) => arrow.step && !ids.includes(arrow.step))
      .map((arrow) => `${part.id}: the drawing links to ${arrow.step}, which is not a step of this part`),
  ].filter(Boolean);
}

function stepProblems(step, part, actors, missing) {
  const arrows = part.arrows.filter((arrow) => arrow.step === step.id);
  const [actor] = step.actors;
  return [
    step.actors.length !== 1 && `${step.id}: has ${step.actors.length} actors, expected exactly one`,
    step.systems.length > 1 && `${step.id}: has ${step.systems.length} systems, expected at most one`,
    ...[...step.actors, ...step.systems].filter((id) => !actors.has(id)).map((id) => `${step.id}: ${id} is not a person or system`),
    !certainties.includes(step.certainty) && `${step.id}: certainty is one of ${certainties.join(', ')}`,
    step.certainty !== 'assumed' && step.sources.length === 0 && `${step.id}: give a source`,
    step.certainty === 'observed' && step.tests.length === 0 && `${step.id}: is observed, so name the test that shows it`,
    step.certainty === 'assumed' && step.questions.length === 0 && `${step.id}: is assumed, so add a question`,
    ...missing(step.id, [...step.sources, ...step.tests]),
    step.text.length === 0 && `${step.id}: say what happens`,
    wordsIn(step.title) > limits.titleWords && `${step.id}: title is longer than ${limits.titleWords} words`,
    wordsIn(step.text[0] ?? '') > limits.textWords && `${step.id}: first paragraph is longer than ${limits.textWords} words`,
    part.view && arrows.length === 0 && `${step.id}: is not linked in the drawing ${part.view}`,
    arrows.length > 0 &&
      actor &&
      actors.get(actor)?.kind !== 'open' &&
      !arrows.some((arrow) => arrow.ends.includes(actor)) &&
      `${step.id}: no arrow in ${part.view} touches ${actor}`,
  ].filter(Boolean);
}

const ownPrograms = ['application', 'component', 'database'];

function actorProblems(actor, missing) {
  return [
    !actor.description && `${actor.id}: say what it is`,
    wordsIn(actor.description) > limits.actorWords && `${actor.id}: description is longer than ${limits.actorWords} words`,
    ownPrograms.includes(actor.kind) && actor.sources.length === 0 && `${actor.id}: give the file it starts from`,
    ...missing(actor.id, actor.sources),
  ].filter(Boolean);
}

function connectionProblems(processes, actors, talks) {
  const pair = (from, to) => `${from} -> ${to}`;
  const steps = processes.flatMap(stepsOf);
  const drawn = new Set(talks.map(({ from, to }) => pair(from, to)));
  const walked = new Map(steps.flatMap((step) => step.systems.map((system) => [pair(step.actors[0], system), step.id])));
  const active = new Set(steps.flatMap((step) => [...step.actors, ...step.systems]));
  return [
    ...[...walked].filter(([connection]) => !drawn.has(connection)).map(([connection, step]) => `${step}: connections.c4 has no ${connection}`),
    ...talks
      .filter(({ from, to }) => active.has(from) && active.has(to) && !walked.has(pair(from, to)))
      .map(({ from, to }) => `connections.c4: no step uses ${pair(from, to)}`),
  ];
}
