import { button, composer, note, section, stack } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { isFinished } from '../../core/session-outcome.js';

const hints = Object.freeze({
  queued: 'Saved instructions reach the first role when the team starts.', paused: 'Saved instructions reach the role when you resume.', interrupted: 'Saved instructions reach the role when you resume.',
});

/** Sends someone who only has a question to Ask on the session's Work Item (system ADR-0031). '' without a Work Item. */
export function askPointer(session) {
  const id = String(session.execution?.workItemId ?? '');
  if (!/^[1-9][0-9]{0,19}$/.test(id)) return '';
  return note({ html: `Only want to know where it stands? <a href="#work/${escape(encodeURIComponent(id))}">Ask about this work</a> on its Work Item. The agents never see a question asked there.` });
}

/** Where a person tells the Role that starts next something. '' for a session in which no Role will start. */
export function steerPart({ session, canOperate, path, draft }) {
  if (isFinished(session) || session.status === 'exporting' || !canOperate || path === 'new_session') return '';
  return section({ id: 'session-steer', title: 'Tell the next role something', body: stack([
    composer({
      form: 'message', id: 'operator-message', label: 'Steer the next execution', value: draft, maxlength: 16000, placeholder: 'Add a constraint, clarify the objective or leave a note for the next role…',
      note: hints[session.status] ?? 'Saved instructions reach the next role that starts. To give them to the role working now, pause and resume.', actions: button({ label: 'Save instruction', icon: 'send', type: 'submit' }),
    }), askPointer(session),
  ]) });
}
