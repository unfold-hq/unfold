import { badge, button, callout, choices, cluster, dialogFrame, disclosure, field, note, row, rows, section, stack } from '../../components/index.js';
import { candidateSteps, crackStates, crackSteps, maxCracksPerBug, sameLogin, severityChoices, traceRules } from '../../core/attribution.js';
import { escape } from '../../core/dom.js';
import { dateTime, percent, plural } from '../../core/format.js';

const person = name => `<strong>${escape(name)}</strong>`;
const outsideRef = item => item.externalRef ? `<code>${escape(item.externalRef)}</code>` : '';
const workRef = item => ({ title: item.title || `Work Item ${item.workItemId}`, href: `#work/${item.workItemId}` });
const small = options => button({ size: 'sm', ...options });

function crackFacts(crack) {
  const parts = [];
  if (crack.severity) parts.push(severityChoices.find(choice => choice.value === crack.severity)?.label ?? crack.severity);
  if (crack.share) parts.push(crack.share === 'primary' ? 'primary cause' : 'contributing cause');
  if (crack.discovery) parts.push({ self: 'self-reported', discovered: 'found by someone else', concealed: 'concealed' }[crack.discovery] ?? crack.discovery);
  if (crack.play) parts.push(`pull request #${crack.play}`);
  return parts.join(' · ');
}

function crackHistory(crack, now) {
  const lines = [`Proposed by ${person(crack.proposedBy)} ${escape(dateTime(crack.proposedAt))}`];
  if (crack.confirmedBy?.length >= 2) lines.push(`Confirmed by ${person(crack.confirmedBy[1])} ${escape(dateTime(crack.confirmedAt))}`);
  if (crack.state === 'confirmed' && !crack.resolution && crack.disputeUntil) lines.push(now > Date.parse(crack.disputeUntil) ? 'The owner’s five working days to dispute have passed' : `The owner${crack.steward ? ` ${person(crack.steward)}` : ''} can dispute until ${escape(dateTime(crack.disputeUntil))}`);
  if (crack.disputedBy) lines.push(`Disputed by ${person(crack.disputedBy)} ${escape(dateTime(crack.disputedAt))}${crack.disputeReason ? `: “${escape(crack.disputeReason)}”` : ''}`);
  if (crack.resolvedBy) lines.push(`${crack.resolution === 'unlinked' ? 'Unlinked' : 'Upheld'} by referee ${person(crack.resolvedBy)} ${escape(dateTime(crack.resolvedAt))}`);
  if (crack.evolvedBy) lines.push(`Marked as a changed requirement by ${person(crack.evolvedBy)} ${escape(dateTime(crack.evolvedAt))}`);
  if (crack.mended) lines.push(`Fixed in #${escape(crack.mended.pr)}${crack.mended.by ? ` by ${person(crack.mended.by)}` : ''}${crack.mended.bySteward ? ' (the owner)' : ''}${crack.mended.confirmedAt ? ', fix confirmed' : ', fix stands 30 days before it counts'}`);
  return lines;
}

function crackRow(crack, viewer, { now, side, busy }) {
  const meta = crackStates[crack.state] ?? crackStates.proposed;
  const steps = crackSteps(crack, viewer, { now });
  const act = (step, options) => steps[step].allowed ? small({ data: { id: crack.id }, disabled: busy, ...options }) : '';
  const actions = [
    act('confirm', { label: 'Confirm', icon: 'check', variant: 'primary', action: 'trace-confirm' }),
    act('dispute', { label: 'Dispute', icon: 'alert', action: 'trace-dispute' }),
    act('resolve', { label: 'Resolve as referee', icon: 'shield', action: 'trace-resolve' }),
    act('evolved', { label: 'Requirement changed', icon: 'refresh', action: 'trace-evolved', data: { card: crack.card.workItemId, bug: crack.bug.workItemId, crack: crack.id } }),
  ].filter(Boolean);
  const why = [steps.confirm, steps.dispute, steps.resolve].map(step => step.why).filter(Boolean)[0] || '';
  const other = side === 'bug' ? crack.card : crack.bug;
  return row({
    id: `trace-crack-${crack.id}`, icon: meta.glyph, tone: meta.tone, ...workRef(other), badge: badge({ tone: meta.tone, label: meta.label, title: meta.detail, size: 'sm' }),
    textHtml: crack.note ? `<span data-private>${escape(`“${crack.note}”`)}</span>` : '', meta: [side === 'bug' ? 'may have caused this' : 'a bug', escape(crackFacts(crack)), crack.steward ? `owner ${person(crack.steward)}` : '', outsideRef(other)],
    extra: stack([...crackHistory(crack, now).map(line => note({ html: line })), cluster(actions), why && !actions.length ? note({ text: why }) : ''], { gap: 'xs' }),
  });
}

function candidateRow(candidate, viewer, { open, fixFiles, bug }) {
  const steps = candidateSteps(candidate, viewer, open);
  const state = candidate.attribution ? crackStates[candidate.attribution] : null;
  const why = steps.self && !candidate.attribution && steps.propose.allowed ? 'You merged this pull request, so you are probably its owner: Ploeg records your proposal as self-reported, which weighs half.' : steps.propose.why;
  return row({
    icon: state ? state.glyph : 'pull-request', tone: state?.tone, ...workRef(candidate.card),
    badge: [candidate.reverted ? badge({ tone: 'danger', label: 'Reverted', size: 'sm', title: 'This pull request was reverted; a link to it is at least S2.' }) : '', state ? badge({ tone: state.tone, label: `Already ${state.label.toLowerCase()}`, size: 'sm' }) : ''].join(''),
    text: `${plural(candidate.sharedFiles, 'file')} of ${fixFiles} the fix touched (${percent(candidate.share)}).`,
    meta: [`Pull request #${escape(candidate.play)} in ${escape(candidate.repo)}`, `merged ${escape(dateTime(candidate.mergedAt))}${candidate.mergedBy ? ` by ${person(candidate.mergedBy)}` : ''}`, outsideRef(candidate.card)],
    extra: stack([
      candidate.files.length ? disclosure({ summary: plural(candidate.files.length, 'shared path'), plain: true, id: `trace-files-${candidate.card.workItemId}-${candidate.play}`, body: rows(candidate.files.map(file => row({ titleHtml: `<code>${escape(file)}</code>` }))) }) : '',
      cluster([
        steps.propose.allowed ? small({ label: 'Propose as cause', icon: 'plus', action: 'trace-propose', data: { card: candidate.card.workItemId, play: candidate.play } }) : '',
        steps.evolved.allowed ? small({ label: 'Requirement changed', icon: 'refresh', variant: 'ghost', action: 'trace-evolved', data: { card: candidate.card.workItemId, bug } }) : '',
      ]),
      why ? note({ text: why }) : '',
    ], { gap: 'sm' }),
  });
}

function whoYouAre(viewer) {
  if (!viewer.canAct && viewer.reason) return callout({ tone: 'attention', title: 'You can read this, not act on it', body: `<p>${escape(viewer.reason)}</p>` });
  return viewer.login ? note({ html: `Ploeg knows you as ${person(viewer.login)}. It compares that with the owner of each change (the person who approved or merged it) and its proposer.` }) : '';
}

function candidateList(found, viewer, { open, bug }) {
  const { candidates, since, until, fixFiles, fixFilesTruncated } = found;
  if (!candidates?.length) return '';
  const when = since && until ? ` merged between ${dateTime(since)} and ${dateTime(until)}` : '';
  return section({
    id: 'work-trace-candidates', title: 'Candidates Ploeg found', count: candidates.length, level: 4,
    description: `Earlier pull requests of this Team${when} that touched a file this bug’s fix touched, most shared files first. A shared file is a lead, not proof.${fixFilesTruncated ? ' The fix touched more files than Ploeg keeps, so the list may miss a cause.' : ''}`,
    body: rows(candidates.map(candidate => candidateRow(candidate, viewer, { open, fixFiles, bug })), { framed: true, ordered: true }),
  });
}

/**
 * The part of a Work Item page that traces a bug: Ploeg's candidate causes with Propose and Requirement changed, the
 * attributions on this bug with Confirm, Dispute and Resolve where the viewer may take them, the bugs already traced to
 * this Work Item, and the rules. Empty when Ploeg sent neither candidates nor attributions, so a Work Item that is not
 * a bug shows nothing. `result` is the outcome of the last step, shown as a status message.
 * @param {{ workItemId: string, candidates: object|null, cracks: object[], viewer: object, demo: boolean }} trace
 * @param {{ now?: number, busy?: boolean, open?: boolean, result?: { tone: string, title: string, text: string } | null }} [options]
 */
export function tracePart(trace, { now = Date.now(), busy = false, result = null, open: opened = false } = {}) {
  if (!trace) return '';
  const id = trace.workItemId;
  const found = trace.candidates ?? {};
  const asBug = trace.cracks.filter(crack => crack.bug.workItemId === id);
  const asCard = trace.cracks.filter(crack => crack.card.workItemId === id && crack.bug.workItemId !== id);
  const total = asBug.length + (found.candidates?.length ?? 0) + asCard.length;
  if (!total) return '';
  const open = asBug.filter(crack => ['proposed', 'confirmed', 'disputed'].includes(crack.state)).length;
  const viewer = trace.viewer ?? { login: null, canAct: false, reason: '' };
  const cracks = (title, list, side) => list.length ? section({ title, count: list.length, level: 4, description: side === 'bug' && open >= maxCracksPerBug ? 'It has as many as one bug may have.' : '', body: rows(list.map(crack => crackRow(crack, viewer, { now, side, busy })), { framed: true, ordered: true }) }) : '';
  return section({
    id: 'work-trace', title: asCard.length === total ? 'Bugs traced to this Work Item' : 'Trace this bug', count: total, level: 3, fold: true, open: opened || Boolean(result), note: 'A link is an inquiry, not a verdict.',
    body: `<div${busy ? ' aria-busy="true"' : ''}>${stack([
      trace.demo ? note({ text: 'Sample data. The actions check Ploeg’s rules and record nothing.' }) : '', whoYouAre(viewer),
      result ? `<div id="work-trace-result" tabindex="-1" role="status">${callout({ tone: result.tone, title: result.title, body: `<p>${escape(result.text)}</p>` })}</div>` : '',
      cracks('On this bug', asBug, 'bug'), candidateList(found, viewer, { open, bug: id }), cracks('Bugs traced to this Work Item', asCard, 'card'),
      disclosure({ id: 'work-trace-rules', summary: 'How tracing a bug works', plain: true, body: `<ol class="prose">${traceRules.map(rule => `<li>${escape(rule)}</li>`).join('')}</ol>`, open: !asBug.length && !asCard.length }),
    ], { gap: 'lg' })}</div>`,
  });
}

const shareChoices = [{ value: 'primary', label: 'Primary cause', hint: 'This pull request is the main reason the bug exists.' }, { value: 'contributing', label: 'Contributing cause', hint: 'It made the bug possible or worse; another change is the main cause.' }];
const discoveryChoices = [{ value: 'discovered', label: 'Discovered', hint: 'Someone other than the change’s owner found it.' }, { value: 'concealed', label: 'Concealed', hint: 'The change’s owner merged this bug’s fix without linking it. Ploeg checks this.' }];
const pick = (name, legend, options, rest) => choices({ name, id: `trace-${name}`, legend, options, ...rest });
const keep = (value, options) => [{ value: '', label: `Keep ${value ?? 'it'}` }, ...options.filter(choice => choice.value !== value)];
const noteField = (hint = 'Optional. At most 2000 characters; it is kept in Ploeg’s audit log.') => field({ id: 'trace-note', name: 'note', label: 'Note', type: 'textarea', rows: 3, maxlength: 2000, hint });
const hidden = (name, value) => `<input type="hidden" name="${name}" value="${escape(value)}">`;

function stepDialog({ step, id, bug, title, body, submit, variant = 'primary', demo }) {
  return dialogFrame({ form: 'trace-step', data: { step, id, bug: bug || undefined }, title, body: [...body, demo ? note({ text: 'Demo: this checks Ploeg’s rules and records nothing.' }) : ''], actions: [button({ label: 'Cancel', action: 'close-dialog' }), button({ label: submit, variant, type: 'submit' })] });
}

const known = target => note({ text: [severityChoices.find(choice => choice.value === target.severity)?.label ?? '', target.share ? `${target.share} cause` : '', `proposed by ${target.proposedBy}`].filter(Boolean).join(' · ') });

const dialogs = Object.freeze({
  propose: (target, { bugName, bug, viewer }) => ({
    id: target.card.workItemId, bug: bug?.workItemId, title: 'Propose a cause', submit: 'Propose as cause', body: [
      `<p>You propose that pull request #${escape(target.play)} of <strong>${escape(target.card.title)}</strong> caused ${bugName}. A second person who is neither the change’s owner (the person who approved or merged it) nor you must confirm it before the bug is linked to the change.</p>`,
      sameLogin(viewer?.login, target.mergedBy) ? note({ text: 'You merged this pull request, so you are probably its owner. Ploeg then records the proposal as self-reported, which weighs half.' }) : '',
      hidden('play', target.play),
      pick('severity', 'Severity', severityChoices, { required: true, hint: 'As triage set it. A reverted pull request is at least S2.' }),
      pick('share', 'Share', shareChoices, { required: true, value: 'primary' }),
      pick('discovery', 'How it was found', discoveryChoices, { value: 'discovered', hint: 'Ploeg records self when the change’s owner proposes.' }),
      noteField('Optional. Say what in the pull request caused the bug. At most 2000 characters; it is kept in Ploeg’s audit log.'),
    ],
  }),
  evolved: (target, { bugName }) => ({
    id: target.card, bug: target.bug, title: 'Requirement changed?', submit: 'Mark as changed requirement', body: [
      `<p>${bugName} is no defect of <strong>${escape(target.title || `Work Item ${target.card}`)}</strong>: the requirement changed after it was accepted. It gets no link.</p>`,
      note({ text: 'A proposed attribution becomes a changed requirement; a confirmed one cannot. The owner of a change cannot decide this for their own change.' }),
      target.crack ? hidden('crack', target.crack) : '', noteField(),
    ],
  }),
  confirm: (target, { bugName, card }) => ({
    id: target.id, title: 'Confirm this link?', submit: 'Confirm cause', body: [
      `<p>You are the second person: you agree that ${card} caused ${bugName}. Once you confirm, the bug is linked to the change and its owner has five working days to dispute.</p>`, known(target),
      pick('severity', 'Severity', keep(target.severity, severityChoices), { value: '', hint: 'Correct it only when triage got it wrong.' }), pick('share', 'Share', keep(target.share, shareChoices), { value: '' }), noteField(),
    ],
  }),
  dispute: (target, { bugName, card }) => ({
    id: target.id, title: 'Dispute this link?', submit: 'Dispute', body: [
      `<p>You are the owner of ${card}: you approved or merged it. Say why ${bugName} did not come from it. A referee who took no part decides, and that decision is final. Until then the link keeps counting.</p>`, known(target),
      field({ id: 'trace-reason', name: 'reason', label: 'Reason', type: 'textarea', rows: 3, maxlength: 2000, required: true, hint: 'Required. At most 2000 characters.' }),
    ],
  }),
  resolve: (target, { bugName, card }) => ({
    id: target.id, title: 'Resolve this dispute', submit: 'Record decision', body: [
      `<p>The owner disputed that ${card} caused ${bugName}${target.disputeReason ? `: “${escape(target.disputeReason)}”` : '.'} As a referee who took no part, decide. The decision is final. If your team names referees, only they can resolve.</p>`, known(target),
      pick('resolution', 'Decision', [{ value: 'upheld', label: 'Uphold', hint: 'The link stands, confirmed again.' }, { value: 'unlinked', label: 'Unlink', hint: 'The link is removed and stays in its history.' }], { required: true }), noteField(),
    ],
  }),
});

/**
 * The dialog for one attribution step. `step` is propose, evolved, confirm, dispute or resolve; `target` is the
 * candidate (propose), the card to mark (evolved: `{ card, title, crack }`) or the attribution (the others).
 * @param {string} step
 * @param {object} target
 * @param {{ bug: { workItemId: string, title: string }, viewer: object, demo: boolean }} context
 */
export function stepDialogMarkup(step, target, { bug, viewer, demo = false } = {}) {
  const context = { bug, viewer, bugName: `<strong>${escape(bug?.title || 'this bug')}</strong>`, card: `<strong>${escape(target.card?.title ?? '')}</strong>` };
  return stepDialog({ step, demo, ...(dialogs[step] ?? dialogs.resolve)(target, context) });
}
