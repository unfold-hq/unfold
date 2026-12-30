import { button, choices, cluster, dl, field, form, note, stack } from '../../components/index.js';
import { escape } from '../../core/dom.js';

const asCode = values => [values].flat().filter(value => typeof value === 'string' && value).map(value => `<code>${escape(value)}</code>`).join(', ');

function detailOf({ detail, title }) {
  if (!detail || detail === title) return '';
  let parsed = null;
  try { parsed = JSON.parse(detail); } catch { return note({ text: detail }); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return note({ text: detail });
  const facts = [['Tool', asCode(parsed.permission)], ['Asks for', asCode(parsed.patterns)], ['Matching requests', asCode(parsed.always)]].filter(([, value]) => value);
  return facts.length ? dl(facts, { rows: true }) : note({ text: detail });
}

function permissionStanding(request, role, { canOperate }) {
  const decide = (label, decision, options) => button({ label, action: 'permission', data: { id: request.id, decision }, ...options });
  return {
    id: `permission-${request.id}`, tone: 'attention', icon: 'lock', head: `${role} asks for permission`, sub: 'The role waits until you decide.',
    extra: stack([
      `<p data-private><strong>${escape(request.title)}</strong></p>`, detailOf(request),
      canOperate ? cluster([decide('Allow once', 'once', { icon: 'check', variant: 'primary' }), decide('Allow matching requests', 'always'), decide('Reject', 'reject', { variant: 'danger-ghost' })]) : note({ text: 'An operator decides this request.' }),
    ]),
  };
}

const wordsOf = (question, request, index) => question.question || question.header || request.title || `Question ${index + 1}`;

/** The questions of a request; one without a list asks its own detail or title. */
export const questionsOf = request => request.questions?.length ? request.questions : [{ question: request.detail || request.title }];

function questionFields(request, question, index, draft) {
  const base = `question-${request.id}-${index}`;
  const asked = { request: request.id, index };
  const options = (question.options || []).map(option => typeof option === 'string' ? { label: option } : option).filter(option => option?.label);
  const words = wordsOf(question, request, index);
  const own = field({ id: `${base}-other`, name: `other-${index}`, label: options.length ? 'Or answer in your own words' : words, autocomplete: 'off', maxlength: 4000, placeholder: 'Type your answer', value: draft.other[index] || '', data: { questionOther: true, ...asked } });
  if (!options.length) return own;
  return stack([choices({ id: base, name: `answer-${index}`, legend: words, value: draft.choices[index], options: options.map(({ label, description }) => ({ value: label, label, hint: description })), data: { questionChoice: true, ...asked } }), own], { gap: 'sm' });
}

const noDraft = Object.freeze({ choices: {}, other: {}, error: '' });

function questionStanding(request, role, { canOperate, drafts }) {
  const questions = questionsOf(request);
  const draft = drafts.get(request.id) ?? noDraft;
  return {
    id: `permission-${request.id}`, tone: 'attention', icon: 'help-circle', head: `${role} has a question`, sub: 'The role waits for your answer.',
    extra: canOperate
      ? form({ name: 'question', id: `question-${request.id}`, data: { id: request.id }, novalidate: true, fields: questions.map((question, index) => questionFields(request, question, index, draft)).join(''), error: draft.error, actions: button({ label: 'Send answer', icon: 'send', variant: 'primary', type: 'submit' }) })
      : stack([...questions.map((question, index) => `<p data-private>${escape(wordsOf(question, request, index))}</p>`), note({ text: 'An operator answers this question.' })]),
  };
}

/** Everything a Role waits for a person to answer or to allow, the oldest first. */
export function requestStandings(model) {
  return model.permissions.filter(({ resolved }) => !resolved).map(request => {
    const role = model.session.runs.find(({ id }) => id === request.runId)?.roleName || 'The team';
    return (request.kind === 'permission' ? permissionStanding : questionStanding)(request, role, model);
  });
}
