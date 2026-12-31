import { escape } from '../../core/dom.js';
import { money, namedDate, plural } from '../../core/format.js';
import { startPermissionLimits, utcDay } from '../../core/start-permission.js';
import { hearsBack, permissionBody, permissionProblems } from '../../core/start-permission-form.js';
import { button, callout, cluster, demoNote, dialogFrame, field, note, row, rows, section, skeleton, stack } from '../../components/index.js';

const day = value => namedDate(`${value}T12:00:00`);
const bounds = ({ perDay, budgetUsd, until }) => `at most ${plural(perDay, 'job')} a day, each at most ${money(budgetUsd)} for one attempt, up to and including ${day(until)}`;
const stop = (permission, label) => button({ label: 'Stop', size: 'sm', variant: 'danger-ghost', action: 'start-permission-end', ariaLabel: label, data: { permission: permission.id, person: permission.mine ? '' : permission.person } });

const heard = {
  yes: { text: 'You get a notice when their work needs you or its pull request is ready.' },
  no: { html: 'Their work shows on Now, but nothing tells you when it needs you. <a href="#settings/notifications">Turn on notifications</a>' },
};

const ownPermission = (permission, hears) => [
  `<p>Yours start work here without asking: ${escape(bounds(permission))}.</p>`,
  note({ text: `${permission.startedToday} of ${permission.perDay} started today.` }),
  note(heard[hears] ?? { text: 'Their work shows on Now under Handed off by you.' }),
  cluster([button({ label: 'Change', size: 'sm', action: 'start-permission-edit' }), stop(permission, 'Stop your AI clients from starting work here without asking')]),
];

const offer = [
  note({ text: 'An AI client you connect to Unfold, such as Claude, asks you to confirm each job it starts here.' }),
  button({ label: 'Start without asking', size: 'sm', action: 'start-permission-edit' }),
];

const otherRow = permission => row({ title: permission.person, icon: 'user', text: bounds(permission), controls: permission.mayEnd ? stop(permission, `Stop the AI clients of ${permission.person} from starting work here without asking`) : '' });

const inShort = (own, others) => own ? `Yours start without asking, until ${day(own.until)}` : others.length ? `Those of ${plural(others.length, 'colleague')} start without asking` : 'They ask you each time';

/**
 * The part of a project's settings that says whether AI clients start work there without asking, for the person and for
 * colleagues, with whether the person hears about that work and how to allow, change and stop it. Empty where this
 * Unfold serves no AI client over HTTPS. `notices` is `GET /api/me/notifications`, or null while it is not read.
 */
export function permissionSection({ permissions, mayEdit, notices = null }, open = false) {
  if (!permissions) return '';
  const own = permissions.find(permission => permission.mine);
  const others = permissions.filter(permission => !permission.mine);
  if (!mayEdit && !others.length) return '';
  return section({
    id: 'project-permissions', title: 'AI clients', fold: true, open, note: escape(inShort(own, others)),
    body: stack([...(own ? ownPermission(own, hearsBack(notices)) : mayEdit ? offer : []), rows(others.map(otherRow), { label: 'Colleagues', framed: true })]),
  });
}

/** What the person agrees to, word for word, or what to fill in first. */
export function permissionAgreement({ values, offer: offered, now }) {
  return Object.keys(permissionProblems(values, now)).length ? note({ text: 'Fill in the three limits to read what you allow.' }) : `<p>${escape(permissionBody(values, offered).statement)}</p>`;
}

function limitFields({ values, offer: offered, now }) {
  return [
    field({ id: 'permission-per-day', label: 'Jobs a day', name: 'perDay', type: 'number', inputmode: 'numeric', min: 1, max: startPermissionLimits.perDay, step: 1, required: true, value: values.perDay, hint: 'Counted per UTC day. After that they ask you again.' }),
    field({ id: 'permission-budget', label: 'At most for one attempt', name: 'budget', type: 'money', required: true, value: values.budget, hint: offered.budgetUsd === null ? 'It can only lower what the Team may spend.' : `The project itself sets at most ${money(offered.budgetUsd)}. The lower of the two counts.` }),
    field({ id: 'permission-until', label: 'Last day', name: 'until', type: 'date', required: true, min: utcDay(now), max: utcDay(now, startPermissionLimits.days), value: values.until, hint: `At most ${startPermissionLimits.days} days ahead. You can stop it any day before.` }),
    section({ id: 'permission-words', title: 'What you allow', level: 3, body: `<div id="permission-text">${permissionAgreement({ values, offer: offered, now })}</div>` }),
  ];
}

/** The sheet in which a person lets the AI clients they connected start work in a project. `model` is `{ values, offer, message, now, demo }`; without an offer it says what the project needs first. */
export function permissionForm(model) {
  const { offer: offered = null, message = '', demo = false } = model;
  return dialogFrame({
    title: 'Let your AI clients start work', titleId: 'confirm-title', form: 'start-permission',
    body: [
      demo ? demoNote('What you change here stays in this demo') : '',
      ...(offered ? limitFields(model) : [message ? callout({ icon: 'info', title: 'Not possible yet', body: `<p>${escape(message)}</p>` }) : skeleton({ rows: 3 })]),
      '<div id="permission-failure" role="alert"></div>',
    ],
    actions: [button({ label: offered ? 'Cancel' : 'Close', variant: 'ghost', action: 'close-dialog' }), offered ? button({ label: 'Allow this', type: 'submit', variant: 'primary' }) : ''],
  });
}
