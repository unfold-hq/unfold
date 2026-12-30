import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { parseRemote } from '../shared/extensions/vscode/src/git-remotes.js';
import { startRequestId } from '../shared/public/core/start-request.js';
import { startChoice } from '../shared/src/mcp-start-work.js';
import { placeHere, placeNamed } from '../shared/src/start-place.js';
import { startPlan } from '../shared/src/start-plan.js';

const run = promisify(execFile);
const titleLength = 120;
const longest = { title: 200, brief: 20_000 };
const placesOffered = 60;

function titleOf(line) {
  if (line.length <= titleLength) return line;
  const cut = line.slice(0, titleLength - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : cut.length)}…`;
}

/**
 * What `/start` asks for: an optional place ("in acme/web: …"), the first line as the title and the rest as the brief.
 * One line is both.
 * @param {string} text
 */
export function startWords(text) {
  const named = /^in\s+([^:\n]{1,256}):\s*([\s\S]*)$/i.exec(text.trim());
  const place = named ? named[1].trim() : '';
  const said = (named ? named[2] : text).trim();
  const [first, ...rest] = said.split('\n');
  const brief = rest.join('\n').trim();
  return { place, title: titleOf(first.trim()), brief: brief && first.trim().length <= titleLength ? brief : said, team: '', agent: '' };
}

/** The repositories the Git remotes of a folder point at, as `owner/repo`. None when it is no clone or Git is missing. */
export async function openRepositories(folder) {
  try {
    const { stdout } = await run('git', ['-C', folder, 'remote', '-v'], { timeout: 5000 });
    return [...new Set(stdout.split('\n').map(line => parseRemote(line.split(/\s+/)[1])?.path).filter(Boolean))];
  } catch { return []; }
}

const placesOf = ({ projects, targets }) => [...projects.map(({ name }) => name), ...targets.map(({ repository }) => repository)];

/** The start behind the words a person wrote, or one sentence that says what is missing. */
export function startOf(options, words, open, demo) {
  if (options.message) return options.message;
  if (!words.title) return 'Give the work a title.';
  if (words.title.length > longest.title || words.brief.length > longest.brief) return `A title is at most ${longest.title} characters and a brief at most ${longest.brief.toLocaleString('en-US')}.`;
  const place = words.place ? placeNamed(options, words.place, open) : placeHere(options, open);
  if (!place) return `You cannot start work in "${words.place}". Name one of: ${placesOf(options).slice(0, placesOffered).join(', ') || 'none yet'}.`;
  const choice = startChoice(options, { ...place, team: words.team, agents: words.agent ? [words.agent] : [] });
  if (typeof choice === 'string') return choice;
  const { message, perform } = startPlan(choice, words.title, words.brief, demo);
  const requestId = startRequestId(words.title, randomUUID());
  return { message, perform: (send, confirmation) => perform(send, { requestId }, confirmation) };
}

const choicesOf = names => names.map(name => ({ const: name, title: name }));

/** The form that asks for a start, filled in with what is known. It has at most four fields, which is all Orca shows. */
export function startForm(options, words, open) {
  const here = placeHere(options, open);
  const suggested = words.place || options.projects.find(({ id }) => id === here.project)?.name || here.repository;
  const places = [...new Set([suggested, ...placesOf(options)].filter(Boolean))].slice(0, placesOffered);
  const agents = options.teams.length === 1 ? (options.teams[0].agents?.choices ?? []).map(({ name }) => name) : [];
  const properties = {
    title: { type: 'string', title: 'What should change', description: 'One line. It names the Work Item and the branch.', minLength: 1, maxLength: longest.title, ...(words.title ? { default: words.title } : {}) },
    brief: { type: 'string', title: 'Brief', description: 'What the agents should do, know and leave alone, and how to tell that it is done.', minLength: 1, maxLength: longest.brief, ...(words.brief ? { default: words.brief } : {}) },
    place: { type: 'string', title: 'Where', description: 'A project gives the agents its goal, files and budget too.', oneOf: choicesOf(places), ...(suggested ? { default: suggested } : {}) },
    ...(options.teams.length > 1 ? { team: { type: 'string', title: 'Team', description: 'Leave it open for the project\'s own Team.', oneOf: choicesOf(options.teams.map(({ id }) => id)) } } : {}),
    ...(agents.length ? { agent: { type: 'string', title: 'Agent', description: 'Leave it open for the usual agents.', oneOf: choicesOf(agents) } } : {}),
  };
  return { type: 'object', properties, required: ['title', 'brief', 'place'] };
}

/** The words of a filled-in start form. */
export function startAnswers(content) {
  const said = key => typeof content?.[key] === 'string' ? content[key].trim() : '';
  return { place: said('place'), title: said('title'), brief: said('brief'), team: said('team'), agent: said('agent') };
}
