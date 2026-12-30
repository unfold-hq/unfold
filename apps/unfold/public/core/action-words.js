import { activityOf, activityStrength, commandSteps } from './activity.js';

const forms = (base, did, doing, tried = `Tried to ${base}`) => Object.freeze({ base, did, doing, tried });

const acts = Object.freeze({
  read: forms('read', 'Read', 'Reading', 'Tried to read'),
  skill: forms('read the skill', 'Read the skill', 'Reading the skill', 'Tried to read the skill'),
  look: forms('look at', 'Looked at', 'Looking at', 'Tried to look at'),
  lookIn: forms('look in', 'Looked in', 'Looking in', 'Tried to look in'),
  search: forms('search for', 'Searched for', 'Searching for', 'Tried to search for'),
  find: forms('look for', 'Looked for', 'Looking for', 'Tried to look for'),
  web: forms('search the web for', 'Searched the web for', 'Searching the web for', 'Tried to search the web for'),
  open: forms('open', 'Opened', 'Opening', 'Tried to open'),
  change: forms('change', 'Changed', 'Changing', 'Tried to change'),
  create: forms('create', 'Created', 'Creating', 'Tried to create'),
  write: forms('write', 'Wrote', 'Writing', 'Tried to write'),
  remove: forms('remove', 'Removed', 'Removing', 'Tried to remove'),
  move: forms('move', 'Moved', 'Moving', 'Tried to move'),
  test: forms('run tests', 'Ran tests', 'Running tests'),
  check: forms('check with', 'Checked with', 'Checking with'),
  stage: forms('stage', 'Staged', 'Staging', 'Tried to stage'),
  commit: forms('commit', 'Committed', 'Committing', 'Tried to commit'),
  push: forms('push', 'Pushed', 'Pushing', 'Tried to push'),
  pullRequest: forms('open the pull request', 'Opened the pull request', 'Opening the pull request', 'Tried to open the pull request'),
  report: forms('write its report', 'Wrote its report', 'Writing its report', 'Tried to write its report'),
  setup: forms('set up with', 'Set up with', 'Setting up with'),
  wait: forms('wait', 'Waited', 'Waiting'),
  plan: forms('update its plan', 'Updated its plan', 'Updating its plan', 'Tried to update its plan'),
  use: forms('use', 'Used', 'Using', 'Tried to use'),
  interrupt: forms('interrupt a command', 'Interrupted a command', 'Interrupting a command', 'Tried to interrupt a command'),
  run: forms('run', 'Ran', 'Running'),
});

const ranAnyway = new Set([acts.run, acts.test, acts.check, acts.setup, acts.wait]);

const withFile = new Set([acts.read, acts.change, acts.create, acts.write]);

const doubled = new Set(['run', 'stop', 'set', 'commit']);
const continuous = base => `${doubled.has(base) ? base + base.at(-1) : base.replace(/e$/, '')}ing`;

const spoken = new Map([
  acts.read, acts.change, acts.create, acts.remove, acts.move, acts.open, acts.commit, acts.push, acts.stage, acts.run, acts.wait, acts.use,
  forms('add', 'Added', 'Adding'), forms('apply', 'Applied', 'Applying'), forms('build', 'Built', 'Building'), forms('check', 'Checked', 'Checking'),
  forms('clone', 'Cloned', 'Cloning'), forms('compare', 'Compared', 'Comparing'), forms('compile', 'Compiled', 'Compiling'), forms('count', 'Counted', 'Counting'),
  forms('delete', 'Deleted', 'Deleting'), forms('edit', 'Edited', 'Editing'), forms('examine', 'Examined', 'Examining'), forms('explore', 'Explored', 'Exploring'),
  forms('fetch', 'Fetched', 'Fetching'), forms('find', 'Looked for', 'Looking for'), forms('format', 'Formatted', 'Formatting'), forms('generate', 'Generated', 'Generating'),
  forms('grep', 'Searched', 'Searching'), forms('inspect', 'Inspected', 'Inspecting'), forms('install', 'Installed', 'Installing'), forms('interrupt', 'Interrupted', 'Interrupting'),
  forms('kill', 'Stopped', 'Stopping'), forms('lint', 'Linted', 'Linting'), forms('list', 'Listed', 'Listing'), forms('look', 'Looked', 'Looking'),
  forms('measure', 'Measured', 'Measuring'), forms('print', 'Printed', 'Printing'), forms('profile', 'Profiled', 'Profiling'), forms('pull', 'Pulled', 'Pulling'),
  forms('rename', 'Renamed', 'Renaming'), forms('restart', 'Restarted', 'Restarting'), forms('review', 'Reviewed', 'Reviewing'), forms('search', 'Searched', 'Searching'),
  forms('set', 'Set', 'Setting'), forms('show', 'Looked at', 'Looking at'), forms('start', 'Started', 'Starting'), forms('stop', 'Stopped', 'Stopping'),
  forms('summarise', 'Summarised', 'Summarising'), forms('summarize', 'Summarized', 'Summarizing'), forms('test', 'Tested', 'Testing'), forms('time', 'Timed', 'Timing'),
  forms('try', 'Tried', 'Trying'), forms('update', 'Updated', 'Updating'), forms('view', 'Looked at', 'Looking at'), forms('write', 'Wrote', 'Writing'),
].flatMap(act => [act.base, `${act.base}s`, continuous(act.base)].map(word => [word, act])));

const kinds = Object.freeze({ read: acts.read, search: acts.search, edit: acts.change, delete: acts.remove, move: acts.move, fetch: acts.open });
const toolNames = new Set(['bash', 'shell', 'sh', 'terminal', 'execute', 'exec', 'command', 'run', 'powershell', 'read', 'write', 'edit', 'multiedit', 'notebookedit', 'apply_patch', 'grep', 'glob', 'list', 'ls', 'find', 'search', 'fetch', 'webfetch', 'websearch', 'skill', 'delete', 'move', 'think', 'task', 'agent', 'tool call', 'str_replace_editor', 'file_editor']);
const planTools = /^(?:todowrite|todo_write|update_?plan|task_tracker)$/i;
const webSearch = /^web_?search$/i;
const connected = /^mcp__(.+?)__(.+)$/;
const appNames = Object.freeze({ clickup: 'ClickUp', github: 'GitHub', gitlab: 'GitLab' });
const appName = name => appNames[name.toLowerCase()] ?? sentenceCase(readable(name));
const newFile = /^new file \S/m;
const hunk = /^@@ line \d+: -(\d+) \+(\d+) @@/gm;
const testRule = /\btests?\b|pytest|jest|vitest|mocha|phpunit|rspec|\bava\b|\btap\b|\btox\b|\bnox\b|unittest|playwright|verify script/;
const commandTitle = /^([^]*?):\s*\$\s+([^]*)$/;
const shippedFirst = [/outcome/, /pull request$/, /^git commit$/, /^git push$/];
const longestCommand = 160;

const oneLine = text => String(text ?? '').replace(/\s+/g, ' ').trim();
const sentenceCase = text => text ? `${text[0].toUpperCase()}${text.slice(1)}` : '';
const readable = name => oneLine(String(name).replace(/^ploeg-/, '').replaceAll(/[-_]+/g, ' '));
const isPath = text => /^[\w@.~/*-]+$/.test(text) && /[/.]/.test(text);
const said = (act, what = '', extra = {}) => ({ act, what: oneLine(what), mono: false, ...extra });
const command = (act, what, extra = {}) => said(act, oneLine(what).slice(0, longestCommand), { mono: true, ...extra });

/** A path as a person names it: the file with the folder it is in. */
export function shortPath(path) {
  const parts = String(path ?? '').split('/').filter(Boolean);
  return parts.length > 2 ? parts.slice(-2).join('/') : parts.join('/');
}

const files = paths => paths.length > 2 ? `${shortPath(paths[0])} and ${paths.length - 1} more` : paths.map(shortPath).join(' and ');

function fieldsOf(input) {
  if (!/^\s*\{/.test(input)) return null;
  try { const value = JSON.parse(input); return value && typeof value === 'object' ? value : null; } catch { return {}; }
}

function host(address) {
  try { return new URL(address).host.replace(/^www\./, ''); } catch { return address; }
}

const plainArguments = args => args.filter(arg => arg && !arg.startsWith('-') && !/^\d*[<>|]/.test(arg));

const lookers = Object.freeze({
  cat: acts.read, less: acts.read, more: acts.read, head: acts.read, tail: acts.read, nl: acts.read, sed: acts.read, jq: acts.read, yq: acts.read,
  ls: acts.lookIn, tree: acts.lookIn, find: acts.lookIn, fd: acts.lookIn,
});
const searchers = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack']);
const takesValue = new Set(['-n', '-c', '-A', '-B', '-C', '-m', '-e', '-f', '--lines', '--bytes', '--glob', '-g', '-t']);
const withoutValues = args => args.filter((arg, index) => !takesValue.has(args[index - 1]));

function looked(step) {
  if (step.program === 'git') return command(acts.look, step.text);
  if (searchers.has(step.program)) {
    const [pattern] = plainArguments(step.args);
    return pattern ? said(acts.search, pattern) : command(acts.run, step.text);
  }
  const act = lookers[step.program];
  const named = step.program === 'find' ? step.args[step.args.findIndex(arg => /^-i?name$/.test(arg)) + 1] : '';
  if (named && step.args.some(arg => /^-i?name$/.test(arg))) return said(acts.find, named);
  if (act === acts.lookIn) return said(act, files((step.program === 'find' ? plainArguments(step.args).slice(0, 1) : plainArguments(step.args)).filter(path => path !== '.')) || 'the folder');
  if (act) {
    const named = plainArguments(withoutValues(step.args)).filter(isPath);
    if (named.length) return said(act, files(named));
  }
  return command(acts.run, step.text);
}

const target = step => plainArguments(step.args).filter(isPath);

function changed(step) {
  const named = target(step);
  if (step.program === 'rm' || step.program === 'rmdir') return said(acts.remove, files(named));
  if (step.program === 'mv' && named.length > 1) return said(acts.move, `${shortPath(named[0])} to ${shortPath(named.at(-1))}`);
  if (step.program === 'mkdir' || step.program === 'touch') return said(acts.create, files(named));
  if (/^(?:sed|perl) -i$/.test(step.rule) && named.length) return said(acts.change, shortPath(named.at(-1)));
  const written = step.rule === 'writes a file' ? />{1,2}\s*["']?([^\s"';&|)]+)/.exec(step.text)?.[1] : '';
  return written ? said(acts.change, shortPath(written)) : command(acts.run, step.text);
}

function message(args) {
  const at = args.findIndex(arg => /^(?:-[a-zA-Z]*m|--message)$/.test(arg));
  const text = at >= 0 ? args[at + 1] ?? '' : args.find(arg => arg.startsWith('--message='))?.slice(10) ?? '';
  return text.startsWith('$(') ? '' : text.split('\n')[0];
}

function shipped(step) {
  if (step.rule === 'git commit') return said(acts.commit, message(step.args));
  if (step.rule === 'git push') return said(acts.push, plainArguments(step.args).slice(2).join(' '));
  if (step.rule === 'git add') return said(acts.stage, files(plainArguments(step.args).slice(1)) || 'its changes');
  if (/outcome/.test(step.rule)) return said(acts.report);
  if (/pull request$/.test(step.rule) && step.args.includes('create') && step.args.some(arg => /^(?:pr|mr|pulls?)$/.test(arg))) return said(acts.pullRequest);
  return command(acts.run, step.text);
}

const waitOf = step => /^\d+$/.test(step.args[0] ?? '') ? said(acts.wait, `${step.args[0]} s`) : command(acts.wait, step.text);

function stepWords(step) {
  if (/<<-?\s*\S/.test(step.text) || (/^python/.test(step.program) && step.args[0] === '-c')) {
    if (/outcome/.test(step.rule)) return said(acts.report);
    if (step.activity !== 'change') return said(acts.run, `a ${/^python/.test(step.program) ? 'Python' : step.program} script`);
  }
  if (step.activity === 'explore' || step.activity === 'orient') return looked(step);
  if (step.activity === 'change') return changed(step);
  if (step.activity === 'ship') return shipped(step);
  if (step.activity === 'verify') return command(testRule.test(step.rule) ? acts.test : acts.check, step.text);
  if (step.activity === 'setup') return command(step.program === 'git' ? acts.run : acts.setup, step.text);
  if (step.activity === 'wait') return waitOf(step);
  return command(acts.run, step.text);
}

function commandWords(input) {
  const steps = commandSteps(input);
  if (!steps.length) return command(acts.run, input);
  const strongest = activityStrength.find(activity => steps.some(step => step.activity === activity)) ?? 'other';
  const candidates = steps.filter(step => step.activity === strongest);
  const told = shippedFirst.map(rule => candidates.find(step => rule.test(step.rule))).find(Boolean) ?? candidates[0];
  return { ...stepWords(told), more: steps.length - 1 };
}

function labelWords(label) {
  const [first, ...rest] = label.split(' ');
  const act = spoken.get(first.toLowerCase());
  if (!act || !rest.length) return null;
  return said(act, rest.join(' '));
}

function executed(title, input) {
  const split = commandTitle.exec(title);
  const label = oneLine(split ? split[1] : title);
  const typed = split && !input ? split[2].trim() : input;
  const repeats = !typed || typed.startsWith(title.replace(/…$/, '')) || title.includes(typed);
  if (label && !toolNames.has(label.toLowerCase()) && (split || !repeats)) return labelWords(label) ?? said(null, label);
  if (/^(?:c-c|ctrl[- ]?c|\^c)$/i.test(typed.trim())) return said(acts.interrupt);
  const known = typed || (toolNames.has(label.toLowerCase()) ? '' : label);
  return known ? commandWords(known.replace(/^`([^]*)`$/, '$1')) : said(acts.run, 'a command');
}

function firstField(fields) {
  const [key, value] = Object.entries(fields ?? {}).find(([, value]) => typeof value === 'string' && value.trim()) ?? [];
  return key ? `${sentenceCase(readable(key))}: ${value}` : '';
}

const withField = (name, fields) => [name, firstField(fields)].filter(Boolean).join(' · ');

function filed(call, title, input, fields, printed) {
  const act = call.toolKind === 'edit' && newFile.test(printed) ? acts.create : call.toolKind === 'edit' && !printed && /^write$/i.test(title) ? acts.write : kinds[call.toolKind];
  const paths = call.paths?.length ? call.paths : [fields?.path, fields?.file_path, fields?.filePath].filter(path => typeof path === 'string');
  const typed = fields ? '' : input;
  if (act === acts.search) {
    const label = searchers.has(title.split(' ')[0].toLowerCase()) || title === input ? null : labelWords(oneLine(title.replaceAll('`', '')));
    if (label) return label;
    const pattern = fields?.pattern ?? fields?.query ?? (typed && !paths.includes(typed) && !typed.startsWith('/') ? typed : toolNames.has(title.toLowerCase()) ? '' : title);
    if (searchers.has(String(pattern).split(' ')[0])) return commandWords(pattern);
    return pattern ? said(act, pattern) : said(acts.lookIn, files(paths.length || !typed ? paths : [typed]) || 'the code');
  }
  if (act === acts.open) return webSearch.test(title) || fields?.query ? said(acts.web, fields?.query ?? typed) : said(act, host(fields?.url ?? (typed || (toolNames.has(title.toLowerCase()) ? '' : title))) || 'a web page');
  if (/^skill$/i.test(title)) return said(acts.skill, readable(typed));
  if (paths.length) return said(act, files(paths));
  if (isPath(typed)) return said(act, shortPath(typed));
  if (toolNames.has(title.toLowerCase())) return said(act, withFile.has(act) ? 'a file' : act === acts.move || act === acts.remove ? 'files' : '');
  return labelled(title || typed, act);
}

function labelled(text, act) {
  const words = labelWords(oneLine(text));
  if (words) return isPath(words.what) ? { ...words, what: shortPath(words.what) } : words;
  return said(act, isPath(text) ? shortPath(text) : text);
}

function other(title, input, fields) {
  if (planTools.test(title)) return said(acts.plan);
  if (fields?.kind === 'InvokeSkillAction') return said(acts.skill, readable(fields.name ?? ''));
  if (/^(?:list|ls|glob)$/i.test(title)) return said(acts.lookIn, shortPath(fields?.path ?? (fields ? '' : input)) || 'the folder');
  const tool = connected.exec(title);
  if (tool) return said(forms('', `Used ${appName(tool[1])}`, `Using ${appName(tool[1])}`, `Tried to use ${appName(tool[1])}`), withField(sentenceCase(readable(tool[2])), fields));
  if (title && !toolNames.has(title.toLowerCase())) return labelWords(oneLine(title)) ?? said(null, title);
  if (!title && input && !fields) return said(null, input);
  return said(acts.use, title ? withField(title, fields) : 'a tool');
}

/** The lines an edit added and removed, as the transcript shows them in its output, or null when it shows none. */
export function changedLines(output) {
  const hunks = [...String(output ?? '').matchAll(hunk)];
  if (!hunks.length) return null;
  return hunks.reduce((sum, [, removed, added]) => ({ added: sum.added + Number(added), removed: sum.removed + Number(removed) }), { added: 0, removed: 0 });
}

/**
 * One tool call as a person says it: a verb and what it was done to, such as "Ran tests" and "npm test". The agent's own
 * label leads where it wrote one, otherwise the words come from the tool, its path or its command. A label that starts
 * with a verb Unfold does not know, or one that claims a result such as "Fix" or "Verify", stays as the agent wrote it,
 * with no verb of its own. `more` counts the other commands behind the same call.
 * @param {{ title?: string, input?: string, toolKind?: string, paths?: string[], status?: string|null, output?: string }} call
 * @returns {{ did: string, doing: string, what: string, mono: boolean, more: number }} `did` reads "Tried to …" when the call failed before it did anything.
 */
export function actionWords(call) {
  const title = String(call.title ?? '').trim();
  const input = String(call.input ?? '').trim();
  const fields = fieldsOf(input);
  const kind = call.toolKind ?? 'other';
  const typed = kind === 'execute' && fields ? String(fields.command ?? fields.cmd ?? '') : input;
  const reports = kind === 'edit' && activityOf({ kind, input, title, paths: call.paths ?? [] }).activity === 'ship';
  const words = reports ? said(acts.report) : kind === 'execute' ? executed(title, typed) : planTools.test(title) || !kinds[kind] ? other(title, input, fields) : filed(call, title, input, fields, String(call.output ?? ''));
  const { act, what, mono, more = 0 } = words;
  if (!act) return { did: '', doing: '', what, mono, more };
  const failed = call.status === 'failed' && !ranAnyway.has(act);
  return { did: failed ? act.tried : act.did, doing: act.doing, what, mono, more };
}

/** Whether those words say that the agent read something. */
export const saysRead = ({ did }) => did === acts.read.did;

/** Those words as one line of plain text: what the agent did, or with `now` what it is doing. */
export function spokenLine({ did, doing, what }, { now = false } = {}) {
  const verb = now ? doing : did;
  return [verb, what].filter(Boolean).join(what && [acts.test.did, acts.test.doing].includes(verb) ? ': ' : ' ');
}
