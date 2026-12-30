/** The harnesses and the models worth a row and a column for a step: what the Team offers there, and what did any work. */
export function pairAxes({ pairs }, step) {
  const tried = pairs.filter(entry => entry.role === step.role);
  const axis = (offered, kind) => [...new Set([...offered, ...tried.map(entry => entry[kind])])];
  return { harnesses: axis(step.harnesses.map(({ key }) => key), 'harness'), models: axis(step.models, 'model') };
}

/** What the page is called: every project, or the one that is shown. */
export const resultsTitle = project => project ? `Results for ${project.name}` : 'Results for every project';
