import { escape } from './dom.js';
import { firstStepOffer } from './first-steps.js';
import { button } from './ui.js';

const practice = `<section class="card now-begin-practice" aria-labelledby="now-begin-practice-title"><div class="card-body"><h2 class="now-begin-title" id="now-begin-practice-title">See how it goes first</h2><p>Give a made-up task away, answer a question and decide on the result. It takes about a minute and costs nothing.</p>${button({ id: 'now-practice', label: 'Try it', icon: 'play', href: '#practice' })}</div></section>`;

function taskRow({ id, title, detail, href, assign }, index) {
  const press = assign ? { ...assign, external: true } : { label: 'Open', href };
  return `<li class="now-begin-task"><div><a class="now-begin-task-title" href="${escape(href)}" data-private>${escape(title)}</a><p class="meta">${escape(detail)}</p></div>${button({ ...press, id: `now-begin-task-${index}`, size: 'sm', variant: index ? 'secondary' : 'primary', ariaLabel: `${press.label}: ${title}` })}</li>`;
}

/** Whether the step is to hand over a task, so that somebody's own tasks help. */
export const handsOver = step => step?.stage === 'task' || step?.stage === 'choose';

/**
 * What Now shows somebody whose agents did nothing yet: the one step to take, with their own tasks that suit a first
 * hand-over when that is the step, and the practice round until they did it.
 * @param {import('./first-steps.js').FirstStep | import('./first-steps.js').FirstWork} step
 * @param {{ practised?: boolean, tasks?: { id: string, title: string, detail: string, href: string, assign: { label: string, href: string } | null }[] }} [person]
 */
export function beginningMarkup(step, { practised = false, tasks = [] } = {}) {
  const { title, text, label, href, action } = firstStepOffer(step);
  const shown = handsOver(step) ? tasks : [];
  const own = shown.length ? `<p>Good ones to start with:</p><ul class="now-begin-tasks">${shown.map(taskRow).join('')}</ul>` : '';
  return `<div class="now now-begin"><section class="card now-begin-step" aria-labelledby="now-begin-step-title"><div class="card-body"><p class="now-begin-label" data-private>${step.stage === 'project' ? `Next step for ${escape(step.name)}` : 'Start here'}</p><h2 class="now-begin-title" id="now-begin-step-title" data-private>${escape(title)}</h2><p data-private>${escape(text)}</p>${own}${button({ id: 'now-begin', label, variant: shown.length ? 'secondary' : 'primary', href, action })}</div></section>${practised ? '' : practice}</div>`;
}
