export type Actor = 'you' | 'agent' | 'second' | 'unfold';

/** The made-up tasks somebody can pick on the page about giving work away; each is a Work Item in Unfold's demo and `actors` says who takes each step. */
export const TASK_EXAMPLES = [
  {
    id: 'window',
    workItem: '114',
    actors: ['you', 'agent', 'second', 'agent', 'second', 'you'],
  },
  {
    id: 'rounding',
    workItem: '105',
    actors: ['you', 'agent', 'second', 'unfold', 'you'],
  },
  {
    id: 'sources',
    workItem: '111',
    actors: ['you', 'agent', 'second', 'you', 'second', 'you'],
  },
  {
    id: 'cart',
    workItem: '109',
    actors: ['you', 'agent', 'second', 'agent', 'second', 'unfold', 'you'],
  },
] as const satisfies readonly { id: string; workItem: string; actors: readonly Actor[] }[];
