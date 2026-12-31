import { markdown } from '../public/core/markdown.js';
import { attachToIssue, canAttachToIssue, canUpdateIssueBody, createIssue, filesIssues, issueBodyFormat, issueProviderLabels, TaskError, trackerName, updateIssueBody, type FiledIssue, type IssueFile, type TaskSourceConfig } from './tasks.ts';

/** A ticket as a person writes it: a title, Markdown when they have more to say, and a picture of what they mean. */
export type NewTicket = { title: string; description: string; picture?: IssueFile };
/** A ticket the tracker just made, by its own id. `warnings` say what did not come along, such as its picture. */
export type MadeTicket = { task: { id: string; url: string }; warnings: string[] };

const longest = { title: 200, description: 20_000, picture: 3 * 1024 * 1024 };
/** The largest request that makes a ticket: its text, and its picture in base64. */
export const newTicketLimit = 128 * 1024 + Math.ceil(longest.picture / 3) * 4;

const pictures = [
  { type: 'image/png', name: 'picture.png', starts: (bytes: Buffer) => bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { type: 'image/jpeg', name: 'picture.jpg', starts: (bytes: Buffer) => bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) },
  { type: 'image/webp', name: 'picture.webp', starts: (bytes: Buffer) => bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP' },
];

function pictureOf(value: unknown): IssueFile {
  const bytes = typeof value === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(value) ? Buffer.from(value, 'base64') : Buffer.alloc(0);
  const kind = pictures.find(({ starts }) => starts(bytes));
  if (!kind || bytes.length > longest.picture) throw new TaskError(400, 'ticket_invalid', `The picture of a ticket is a PNG, JPEG or WebP in base64, of at most ${longest.picture / 1024 / 1024} MiB.`);
  return { name: kind.name, type: kind.type, bytes: new Uint8Array(bytes) };
}

/** The ticket a request describes. The title is one line. */
export function newTicket({ title, description = '', picture }: Record<string, unknown>): NewTicket {
  const invalid = (message: string): never => { throw new TaskError(400, 'ticket_invalid', message); };
  if (typeof title !== 'string' || !title.trim()) return invalid('Say in a few words what the ticket is about.');
  if (title.trim().length > longest.title) return invalid(`The title of a ticket is at most ${longest.title} characters.`);
  if (typeof description !== 'string' || description.length > longest.description) return invalid(`The text of a ticket is at most ${longest.description} characters.`);
  return { title: title.trim().replace(/\s+/g, ' '), description: description.trim(), ...(picture === undefined ? {} : { picture: pictureOf(picture) }) };
}

function refused(error: unknown, source: TaskSourceConfig): unknown {
  if (!(error instanceof TaskError)) return error;
  const tracker = trackerName(source), saying: Record<string, string> = {
    report_write_forbidden: `${tracker} does not let your account make tickets in ${source.name}. Ask for access there.`,
    report_target_missing: `${tracker} could not find ${source.name} with your account.`,
    report_target_closed: `${tracker} takes no new tickets in ${source.name}: it is archived or closed.`,
    report_tracker_failed: error.message,
  };
  return saying[error.code] ? new TaskError(502, 'ticket_refused', saying[error.code]!) : error;
}

/** Adds the picture to a ticket that is there already, so a tracker that takes none leaves the ticket and says so. */
async function withPicture(source: TaskSourceConfig, issue: FiledIssue, description: string, picture: IssueFile): Promise<string[]> {
  const tracker = trackerName(source);
  if (!canAttachToIssue(source)) return [`${tracker} takes no pictures from Unfold, so the ticket has none.`];
  try {
    const url = await attachToIssue(source, source.project, issue, picture);
    if (url && canUpdateIssueBody(source)) await updateIssueBody(source, source.project, issue, [description, `![Picture](${url})`].filter(Boolean).join('\n\n'));
    return [];
  } catch (error) {
    if (!(error instanceof TaskError)) throw error;
    return [`${tracker} did not take the picture, so the ticket has none.`];
  }
}

/** Makes a ticket in the List `source` reads, with the account that source uses. */
export async function makeTicket(source: TaskSourceConfig, { title, description, picture }: NewTicket): Promise<MadeTicket> {
  if (!filesIssues(source.provider)) throw new TaskError(422, 'ticket_unsupported', `Unfold makes tickets in ${issueProviderLabels()}, and not in ${trackerName(source)} yet.`);
  const issue = await createIssue(source, source.project, title, issueBodyFormat(source) === 'html' ? markdown(description) : description).catch(error => { throw refused(error, source); });
  return { task: { id: issue.id, url: issue.url }, warnings: picture ? await withPicture(source, issue, description, picture) : [] };
}
