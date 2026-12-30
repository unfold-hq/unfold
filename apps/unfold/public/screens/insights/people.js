import { escape } from '../../core/dom.js';
import { count, duration, plural } from '../../core/format.js';
import { guideGroups, guideTitle } from '../../core/guides.js';
import { barList, figures, note, section, stack } from '../../core/ui.js';

const notYet = means => ({ value: 'Not yet', quiet: true, href: '#projects', means });

/** How long a new installation took from the first sign-in to a pull request, for an administrator: '' until somebody started on the screen. */
export function onboarding(clocks, now) {
  if (!clocks?.started) return '';
  const goal = `The goal is ${duration(clocks.targetSeconds)}.`, spread = (clock, one) => clocks.started > 1 ? `Median of ${count(clock.count)}, 90% within ${duration(clock.p90)}.` : one;
  const took = (label, clock, one) => clock ? { label, value: duration(clock.p50), means: spread(clock, one) } : null;
  const agent = 'First agent pull request', task = 'First task pull request';
  const first = clocks.agent ? { label: agent, value: duration(clocks.agent.p50), means: `${spread(clocks.agent, 'From the first sign-in.')} ${goal}` } : { label: agent, ...notYet(`${clocks.waitingSince ? `Started ${duration((now - Date.parse(clocks.waitingSince)) / 1000)} ago. ` : ''}${goal}`) };
  const tasks = [took(task, clocks.task.ready, 'On a repository that was ready.'), took(task, clocks.task.afterReadiness, 'After a person merged a pull request that made the repository ready.')].filter(Boolean);
  const waits = !tasks.length && clocks.agent ? [{ label: task, ...notYet('The page of a project says what the next step is.') }] : [];
  return section({ id: 'insights-onboarding', title: 'Onboarding', description: 'From the first sign-in to a pull request.', body: figures([first, ...tasks, ...waits], { label: 'Onboarding' }) });
}

const titles = new Map(guideGroups.flatMap(group => group.guides).map(guide => [guide.id, guideTitle(guide)]));

function noticesFigure({ notices, smallestGroup }) {
  const label = 'Notices opened';
  if (notices.state === 'none') return { label, value: 'None sent', quiet: true, means: 'Everybody chooses their own under Notifications.', href: '#settings/notifications' };
  if (notices.state === 'few') return { label, value: 'Not shown', quiet: true, means: `Counted once ${count(smallestGroup)} people get them, so nobody can be picked out.` };
  const unopened = notices.sent - notices.opened;
  return { label, value: `${count(notices.opened)} of ${count(notices.sent)}`, means: unopened ? `${plural(unopened, 'notice')} left unopened.` : 'Every notice was opened.' };
}

function helpFigure({ help }) {
  const means = [help.people ? `By ${plural(help.people, 'person', 'people')}.` : '', help.unanswered ? `${plural(help.unanswered, 'search', 'searches')} found no answer.` : ''].filter(Boolean).join(' ');
  return { label: 'Help opened', value: count(help.opened), ...(means ? { means } : {}) };
}

function perMoment({ notices, smallestGroup }) {
  if (notices.state !== 'counted') return '';
  const ignored = notices.moments.filter(moment => !moment.opened && moment.sent >= smallestGroup);
  return section({
    level: 3, title: 'What the notices were about',
    body: stack([
      barList(notices.moments.map(({ label, sent, opened }) => ({ label, value: opened, text: `${count(opened)} of ${count(sent)} opened` })), { label: 'Notices per moment', max: Math.max(1, ...notices.moments.map(({ sent }) => sent)) }),
      ignored.length ? note({ html: `Nobody opened a notice about: ${escape(ignored.map(moment => moment.label).join('; '))}. Everybody turns their own moments on and off under <a href="#settings/notifications">Notifications</a>.` }) : '',
    ]),
  });
}

function readMost({ help }) {
  const asked = help.asked.filter(entry => titles.has(entry.guide));
  return asked.length ? section({ level: 3, title: 'Read most in Help', body: barList(asked.map(entry => ({ label: titles.get(entry.guide), value: entry.count, text: plural(entry.count, 'time') })), { label: 'Read most in Help' }) }) : '';
}

/** Whether people use Help, the practice round and their notices, for an administrator and without names: '' while nobody used any of them. */
export function helpAndNotices(uptake, windowName) {
  if (!uptake || (uptake.notices.state === 'none' && !uptake.help.opened && !uptake.practice.started)) return '';
  const { practice } = uptake;
  return section({
    id: 'insights-uptake', title: 'Help and notices', description: 'Counted without names.',
    body: stack([
      figures([noticesFigure(uptake), helpFigure(uptake), { label: 'Practice rounds finished', value: count(practice.finished), means: `${count(practice.started)} started.` }], { label: `Help and notices, last ${windowName}` }),
      perMoment(uptake), readMost(uptake),
    ], { gap: 'lg' }),
  });
}
