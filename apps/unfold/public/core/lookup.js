import { trackerOf } from './tracker-registry.js';
import { state } from './state.js';
import { sessionStatuses, sessionStatus } from './states.js';

/** Plain-language names for each session status, from the shared state vocabulary. */
export const labels = Object.fromEntries(['queued', 'running', 'exporting', 'waiting_input', 'paused', 'completed', 'failed', 'cancelled', 'interrupted'].map(key => [key, sessionStatuses[key].label]));
/** Display names for the providers that link a personal account. */
export const providerLabels = { gitlab: 'GitLab', github: 'GitHub', forgejo: 'Forgejo', clickup: 'ClickUp' };

/** Names a configured repository, falling back to its id. */
export function repoName(id) { return state.bootstrap.repositories.find(repo => repo.id === id)?.name || id; }
/** Names a configured team, falling back to its id. */
export function teamName(id) { return state.bootstrap.teams.find(team => team.id === id)?.name || id; }
/** Names a configured runtime, falling back to its id. */
export function runtimeName(id) { return state.bootstrap.runtimes.find(runtime => runtime.id === id)?.name || id; }
/** Names a configured workspace placement, falling back to its id. */
export function placementName(id) { return state.bootstrap.placements?.find(placement => placement.id === id)?.name || id; }
/** Whether a session is running, waiting for input or exporting. */
export function isActive(session) { return ['running','waiting_input','exporting'].includes(session.status); }
/** The task connections the bootstrap offers. */
export function taskSources() { return state.bootstrap.taskSources || []; }
/** Why `count` task connections are missing for someone who is not an administrator, or '' when none is. */
export function administratorSourcesText(count) { return count ? `${count === 1 ? 'One board or List is' : `${count} boards or Lists are`} read with the account Ploeg holds, so only administrators see ${count === 1 ? 'its' : 'their'} tasks here.` : ''; }
/** The task connection currently selected on the Tasks page. */
export function selectedTaskSource() { return taskSources().find(source => source.id === state.taskSourceId); }
/** Names a tracker provider, falling back to its id. */
export function providerName(id) { return trackerOf(id)?.label || id; }
/** Names a session's status, including the recorded review decision once completed. */
export function statusLabel(session) { return sessionStatus(session).label; }
