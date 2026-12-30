/** Results from Unfold's demo for the three agents that colleagues on the page speak up for. */
export const OPINIONS = [
  { id: 'expensive', harness: 'claude-code', model: 'claude-sonnet-5-6', right: 9, tasks: 10 },
  { id: 'cheap', harness: 'claude-code', model: 'qwen3.8-27b', right: 3, tasks: 4 },
  { id: 'mine', harness: 'openhands', model: 'glm-5.3-flash', right: 9, tasks: 14 },
] as const;

export type OpinionId = (typeof OPINIONS)[number]['id'];

/** Under this many judged tasks Unfold shows no result for an agent. */
export const FEWEST_TASKS = 5;
