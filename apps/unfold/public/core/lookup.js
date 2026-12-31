import { trackerOf } from './tracker-registry.js';
import { state } from './state.js';

/** Display names for the providers that link a personal account. */
export const providerLabels = { gitlab: 'GitLab', github: 'GitHub', forgejo: 'Forgejo', clickup: 'ClickUp' };

/** Names a configured repository, falling back to its id. */
export function repoName(id) { return state.bootstrap.repositories.find(repo => repo.id === id)?.name || id; }
/** The task connections the bootstrap offers. */
export function taskSources() { return state.bootstrap.taskSources || []; }
/** Why `count` task connections are missing for someone who is not an administrator, or '' when none is. */
export function administratorSourcesText(count) { return count ? `${count === 1 ? 'One board or List is' : `${count} boards or Lists are`} read with the account Ploeg holds, so only administrators see ${count === 1 ? 'its' : 'their'} tasks here.` : ''; }
/** The task connection currently selected on the Tasks page. */
export function selectedTaskSource() { return taskSources().find(source => source.id === state.taskSourceId); }
/** Names a tracker provider, falling back to its id. */
export function providerName(id) { return trackerOf(id)?.label || id; }
