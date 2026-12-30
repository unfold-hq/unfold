import { dropZone, filePicture, filePick, fileText, quotation, quotes, stack, textChanges } from '../index.js';
import { meta, story, words } from './shared.js';

export default meta('Files and sources', {
  about: 'Files a person brings, what those files say, and the words something rests on, always with the place where they stand.',
  uses: ['dropZone', 'filePick', 'quotation', 'quotes', 'textChanges', 'fileText', 'filePicture'],
});

const picks = place => [filePick({ id: `${place}-files`, label: 'Choose files', multiple: true }), filePick({ id: `${place}-folder`, label: 'Choose a folder', folder: true })];
const picture = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#7d8b94"/><rect x="48" y="48" width="544" height="64" rx="8" fill="#ffffff"/><rect x="48" y="136" width="360" height="176" rx="8" fill="#ffffff"/></svg>')}`;

export const Empty = story(() => dropZone({ title: 'Drop the prototype and the notes of the conversation here', text: 'A folder with code, documents, pictures and transcripts. At most 40 MB.', picks: picks('empty') }));
export const HoldsFiles = story(() => stack([
  dropZone({ title: 'Add more files', compact: true, picks: picks('more') }),
  dropZone({ title: 'Reading 12 of 40 files', compact: true, busy: true }),
], { gap: 'lg' }));

export const Quote = story(() => stack([
  quotation({ text: 'The hours go to the ledger every night.', source: 'conversation.txt', label: 'The client' }),
  quotation({ text: words.sentence, source: `src/${words.repository}/delivery-date.tsx`, action: 'open-source', data: { id: 1 } }),
  quotation({ source: 'Only the place is known: page 4 of the offer' }),
], { gap: 'lg' }));
export const BesideEachOther = story(() => quotes([
  quotation({ label: 'The prototype', text: 'Large ones go once a year', source: 'src/pages/Visits.tsx' }),
  quotation({ label: 'What was said', text: 'Large ones go every quarter, and some of them every month', source: 'conversation.txt' }),
], { beside: true }));

export const WhatChanged = story(() => textChanges([
  { html: 'A visit without a technician stands at the top <ins>of the list</ins>', note: 'Done when' },
  { html: '<del>An empty day says so</del>', note: 'Done when, gone' },
  { html: '<ins>The list has a filter for the technician and one for the day</ins>', note: 'Done when, new' },
]));

export const OpenFile = story(() => stack([
  fileText('…\nSo a planner opens the list in the morning.\n\n<mark>The hours go to the ledger every night.</mark>\n\nAnd if a day is empty the list has to say so, because now they think that it is still loading.'),
  filePicture({ src: picture, alt: 'The list of visits in the prototype' }),
], { gap: 'lg' }));
