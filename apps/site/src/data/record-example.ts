/** What a person did in Unfold around one change, in the words that Unfold keeps for each action. */
export const RECORDS = [
  { id: 'gave', at: '09:12', path: 'POST /api/ploeg/work-items' },
  { id: 'answered', at: '11:40', path: 'POST /api/ploeg/work-items/1/questions/1/answer' },
  { id: 'approved', at: '14:05', path: 'POST /api/ploeg/work-items/1/approve' },
  { id: 'next', at: '14:20', path: 'POST /api/ploeg/work-items' },
] as const;

export type RecordId = (typeof RECORDS)[number]['id'];

export const TAMPERED: RecordId = 'approved';
