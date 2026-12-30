import { markdown } from '../public/core/markdown.js';
import { createIssue, filesIssues, issueBodyFormat, issueProviderLabels, TaskError, trackerName, type TaskSourceConfig } from './tasks.ts';

/** A ticket as a person writes it: a title and, when they have more to say, Markdown. */
export type NewTicket = { title: string; description: string };
/** A ticket the tracker just made, by its own id. */
export type MadeTicket = { id: string; url: string };

const longest = { title: 200, description: 20_000 };

/** The ticket a request describes. The title is one line. */
export function newTicket({ title, description = '' }: Record<string, unknown>): NewTicket {
  const invalid = (message: string): never => { throw new TaskError(400, 'ticket_invalid', message); };
  if (typeof title !== 'string' || !title.trim()) return invalid('Say in a few words what the ticket is about.');
  if (title.trim().length > longest.title) return invalid(`The title of a ticket is at most ${longest.title} characters.`);
  if (typeof description !== 'string' || description.length > longest.description) return invalid(`The text of a ticket is at most ${longest.description} characters.`);
  return { title: title.trim().replace(/\s+/g, ' '), description: description.trim() };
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

/** Makes a ticket in the List `source` reads, with the account that source uses. */
export async function makeTicket(source: TaskSourceConfig, { title, description }: NewTicket): Promise<MadeTicket> {
  if (!filesIssues(source.provider)) throw new TaskError(422, 'ticket_unsupported', `Unfold makes tickets in ${issueProviderLabels()}, and not in ${trackerName(source)} yet.`);
  try {
    const { id, url } = await createIssue(source, source.project, title, issueBodyFormat(source) === 'html' ? markdown(description) : description);
    return { id, url };
  } catch (error) { throw refused(error, source); }
}
