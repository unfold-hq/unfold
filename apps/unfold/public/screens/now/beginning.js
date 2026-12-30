import { escape } from '../../core/dom.js';
import { firstStepOffer } from '../../core/first-steps.js';
import { button, page, row, rows, section, standing } from '../../components/index.js';

/** One made-up task to try, for somebody who has never seen what agents ask of them. */
export const practiceOffer = rows([row({
  title: 'See how it goes first', icon: 'play', text: 'Give a made-up task away, answer a question and decide on the result. It takes about a minute and costs nothing.',
  controls: button({ id: 'now-practice', label: 'Try it', size: 'sm', href: '#practice' }),
})], { framed: true });

function taskRow({ id, title, detail, href, assign }, index) {
  const press = assign ? { ...assign, external: true } : { label: 'Open', href };
  return row({ id: `now-begin-${id}`, title, href, icon: 'tasks', text: detail, controls: button({ ...press, id: `now-begin-task-${index}`, size: 'sm', variant: index ? 'secondary' : 'primary', ariaLabel: `${press.label}: ${title}` }) });
}

/** Whether the step is to hand over a task, so that somebody's own tasks help. */
export const handsOver = step => step?.stage === 'task' || step?.stage === 'choose';

/**
 * What Now shows somebody whose agents did nothing yet: the one step to take, with their own tasks that suit a first
 * hand-over when that is the step, and the practice round until they did it.
 * @param {import('../../core/first-steps.js').FirstStep | import('../../core/first-steps.js').FirstWork} step
 * @param {{ practised?: boolean, tasks?: { id: string, title: string, detail: string, href: string, assign: { label: string, href: string } | null }[] }} [person]
 */
export function beginningMarkup(step, { practised = false, tasks = [] } = {}) {
  const { title, text, label, href, action } = firstStepOffer(step);
  const shown = handsOver(step) ? tasks : [];
  const about = step.stage === 'project' ? `Next step for ${step.name}. ${text}` : text;
  return page([
    standing({ id: 'now-begin-step', head: title, subHtml: `<span data-private>${escape(about)}</span>`, actions: button({ id: 'now-begin', label, variant: shown.length ? 'secondary' : 'primary', href, action }) }),
    shown.length ? section({ id: 'now-begin-tasks', title: 'Good ones to start with', body: rows(shown.map(taskRow), { label: 'Good ones to start with', framed: true }) }) : '',
    practised ? '' : practiceOffer,
  ]);
}
