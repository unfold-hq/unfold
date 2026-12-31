export const listOf = (value) => (value === undefined ? [] : [value].flat());

const textOf = (element) => (element.description?.md ?? element.description?.txt ?? '').trim();

const paragraphsOf = (text) =>
  text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

const labelled = (paragraphs, label) =>
  paragraphs
    .filter((paragraph) => paragraph.startsWith(`**${label}:**`))
    .map((paragraph) => paragraph.slice(label.length + 5).trim());

const linkedStep = ({ notes }) => (notes?.txt ?? notes?.md)?.match(/\[\[([^\]]+)\]\]/)?.[1];

const parentOf = (id) => id.slice(0, id.lastIndexOf('.'));
const nameOf = (id) => id.split('.').at(-1);

export const viewOf = (partId) => partId.replaceAll('.', '_');

export function readProcesses(exported) {
  const elements = Object.values(exported.elements);
  const relations = Object.values(exported.relations);
  const childrenOf = (id, kind) => elements.filter((element) => element.kind === kind && parentOf(element.id) === id);
  const outgoing = (id, kind) =>
    relations.filter((relation) => relation.kind === kind && relation.source.model === id).map((relation) => relation.target.model);
  const incoming = (id, kind) =>
    relations.filter((relation) => relation.kind === kind && relation.target.model === id).map((relation) => relation.source.model);

  const readStep = (element) => {
    const paragraphs = paragraphsOf(textOf(element));
    return {
      id: element.id,
      anchor: nameOf(element.id),
      title: element.title,
      text: paragraphs.filter((paragraph) => !/^\*\*(Watch out|Question):\*\*/.test(paragraph)),
      watchOuts: labelled(paragraphs, 'Watch out'),
      questions: labelled(paragraphs, 'Question'),
      certainty: element.metadata?.certainty,
      sources: listOf(element.metadata?.source),
      tests: listOf(element.metadata?.test),
      behind: listOf(element.metadata?.behind),
      changesWith: listOf(element.metadata?.['changes-with']),
      actors: incoming(element.id, 'does'),
      systems: outgoing(element.id, 'uses'),
    };
  };

  const readPart = (element) => {
    const view = exported.views[viewOf(element.id)];
    const arrows = (view?.edges ?? []).map((edge) => ({ step: linkedStep(edge), ends: [edge.source, edge.target] }));
    const position = (step) => {
      const index = arrows.findIndex((arrow) => arrow.step === step.id);
      return index === -1 ? arrows.length : index;
    };
    return {
      id: element.id,
      anchor: nameOf(element.id),
      title: element.title,
      view: view && viewOf(element.id),
      arrows,
      steps: childrenOf(element.id, 'step')
        .map(readStep)
        .sort((a, b) => position(a) - position(b)),
    };
  };

  return elements
    .filter((element) => element.kind === 'process')
    .map((element) => ({
      id: element.id,
      title: element.title,
      description: textOf(element),
      begins: element.metadata?.begins,
      ends: element.metadata?.ends,
      flow: element.metadata?.flow,
      checked: element.metadata?.checked,
      guides: listOf(element.metadata?.guide),
      parts: childrenOf(element.id, 'part').map(readPart),
    }));
}

const tones = {
  person: 'people',
  agent: 'agents',
  system: 'ours',
  application: 'ours',
  database: 'ours',
  component: 'ours',
  software: 'others',
  open: 'unclear',
};

export function readActors(exported) {
  return new Map(
    Object.values(exported.elements)
      .filter((element) => element.kind in tones)
      .map((element) => [
        element.id,
        {
          id: element.id,
          kind: element.kind,
          title: element.title,
          description: textOf(element),
          tone: tones[element.kind],
          sources: listOf(element.metadata?.source),
        },
      ]),
  );
}

export const readTalks = (exported) =>
  Object.values(exported.relations)
    .filter((relation) => relation.kind === 'talks')
    .map((relation) => ({ from: relation.source.model, to: relation.target.model, title: relation.title }));

export const stepsOf = (process) => process.parts.flatMap((part) => part.steps);
