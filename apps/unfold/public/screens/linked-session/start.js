import { button, callout, cluster, columns, factChecks, field, form, note, skeleton, stack } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { briefFacts } from '../../core/start-queue.js';

/** The live check under a brief: its length and whether it names acceptance conditions, as the Start lane judges a task. `action` is what Add a Done when list runs. */
export function briefCheck(brief, { action } = { action: 'linked-start-done-when' }) {
  const facts = briefFacts(brief);
  return stack([factChecks(facts), facts.some(fact => fact.ok === null) ? cluster([button({ label: 'Add a Done when list', icon: 'plus', variant: 'ghost', size: 'xs', action })]) : ''], { gap: 'xs' });
}

/** The form that starts a Work Item from a session: title, brief with its live check, then Team and a ready repository, preselected from the session's own; '' for anyone but its owner. */
export function startWorkItemForm(session, options, draft = {}) {
  if (!session.mine) return '';
  if (!options) return skeleton({ rows: 2 });
  if (options.error) return callout({ tone: 'neutral', icon: 'info', title: 'Cannot start a Work Item here', body: `<p>${escape(options.error)}</p>` });
  if (!options.teams.length || !options.targets.length) return note({ text: options.message || 'You have no Team to start a Work Item for.' });
  const chosen = options.targets.some(target => target.key === draft.target) ? draft.target : options.suggested;
  const brief = String(draft.brief ?? '');
  const check = `<div id="linked-start-brief-check" data-brief-check aria-live="polite">${briefCheck(brief)}</div>`;
  return form({
    name: 'linked-session-start', data: { id: session.id },
    fields: [
      field({ id: 'linked-start-title', name: 'title', label: 'Title', maxlength: 200, required: true, value: String(draft.title ?? session.title ?? '').slice(0, 200), placeholder: 'Show customers when their order arrives' }),
      stack([field({ id: 'linked-start-brief', name: 'brief', label: 'Brief', type: 'textarea', rows: 6, maxlength: 20000, required: true, value: brief, placeholder: 'What should change, and what must be true when it is done?', hint: 'Ploeg’s Runs start from this brief alone, not from this session’s conversation.' }), check], { gap: 'sm' }),
      columns([
        field({ id: 'linked-start-team', name: 'team', label: 'Team', type: 'select', required: true, value: draft.team ?? options.teams[0], options: options.teams.map(team => ({ value: team, label: team })) }),
        field({ id: 'linked-start-target', name: 'target', label: 'Repository', type: 'select', required: true, value: chosen, options: options.targets.map(target => ({ value: target.key, label: `${target.repository}${target.baseBranch ? ` @ ${target.baseBranch}` : ''}` })) }),
      ], { min: 'sm' }),
    ],
    actions: [button({ label: 'Start the Work Item', type: 'submit', variant: 'primary' })],
    note: 'Ploeg queues it and runs it with the Team’s budget. Starting it spends nothing; this session is linked to the new Work Item.',
  });
}
