import { elapsedTag } from '../core/elapsed.js';
import { modelName, plural } from '../core/format.js';
import { icon } from '../core/icons.js';
import { lineups } from '../core/run-profile.js';
import { cx, escape, span, tokens, usd } from './parts.js';

const shownLineups = 3;

function initials(name) {
  const parts = name.split(/[\s-]+|(?<=[a-z])(?=[A-Z])/).filter(Boolean);
  return parts.slice(0, 2).map(part => part[0].toUpperCase()).join('');
}

function stop(kind, { mark, about, name, note }) {
  return `<li class="${cx('rl-stop', `is-${kind}`)}"><span class="rl-mark" aria-hidden="true">${mark}</span><span class="rl-words"><span class="rl-about">${escape(about)}</span><strong class="rl-name">${escape(name)}</strong>${note ? `<span class="rl-note">${escape(note)}</span>` : ''}</span></li>`;
}

const madeName = made => made ? `<h3 class="rl-made"><a href="#agents/${escape(made.id)}">${escape(made.name)}</a></h3>` : '';

function harnessStop(harness) {
  if (!harness) return stop('unknown', { mark: icon('bot'), about: 'Harness', name: 'Not reported', note: '' });
  return stop('harness', { mark: escape(initials(harness.name)), about: 'Harness', name: harness.name, note: harness.version ? `Version ${harness.version}` : '' });
}

function modelNote(model) {
  if (model.ownPlan) return 'Chosen in that person’s own Claude plan';
  if (model.insteadOf) return `Stepped in for ${model.insteadOf}`;
  return modelName(model.gatewayName) === model.name ? '' : model.gatewayName;
}

function modelStop(model) {
  if (!model) return stop('unknown', { mark: icon('spark'), about: 'Model', name: 'Not reported', note: '' });
  return stop('model', { mark: icon('spark'), about: 'Model', name: model.name, note: modelNote(model) });
}

function machineStop(model) {
  if (!model?.runsOn) return stop('unknown', { mark: icon('monitor'), about: 'Runs on', name: 'Not known', note: '' });
  return model.ownHardware
    ? stop('own', { mark: icon('monitor'), about: 'Runs on', name: model.runsOn, note: 'Your own hardware' })
    : stop('outside', { mark: icon('globe'), about: 'Runs on', name: model.runsOn, note: 'Outside your organisation' });
}

function roleItem(role, now) {
  const working = role.startedAt !== null;
  const time = working ? elapsedTag(role.startedAt, now) : `<span class="num">${escape(span(role.seconds))}</span>`;
  const runs = role.runs > 1 ? `<span>${working ? '· ' : ''}${escape(plural(role.runs, 'run'))}${working ? ' in total' : ''}</span>` : '';
  return `<li class="${cx('rl-role', working ? 'is-live' : '')}">${working ? '<span class="wp-step-live" aria-hidden="true"></span>' : ''}<strong>${escape(role.role)}</strong>${working ? `<span>at work</span>${time}${runs}` : `${runs}${time}`}</li>`;
}

function compared(lineup) {
  const facts = [lineup.tokens === null ? '' : `${tokens(lineup.tokens)} tokens`, lineup.costUsd === null ? '' : usd(lineup.costUsd)].filter(Boolean);
  return facts.length ? `<p class="rl-facts num">${escape(facts.join(' · '))}</p>` : '';
}

function card(lineup, { now, several }) {
  return `<li class="${cx('rl-card', lineup.working ? 'is-live' : '')}">${madeName(lineup.made)}<ol class="rl-chain" aria-label="Harness, model and machine">${harnessStop(lineup.harness)}${modelStop(lineup.model)}${machineStop(lineup.model)}</ol><div class="rl-foot"><ul class="rl-roles" aria-label="What it did">${lineup.roles.map(role => roleItem(role, now)).join('')}</ul>${several ? compared(lineup) : ''}</div></li>`;
}

/**
 * Who works on a Work Item: the harness, the model it thinks with and the machine that model runs on, as three stops on
 * one line, under the name of the agent when people made one, with the Roles that worked this way under it. Runs with
 * the same agent and the same three share a card; with more than one
 * card, each also says what it used, so they compare. '' while no Run started or Ploeg reported none of it.
 * @param {object} live A `liveModel` result.
 * @param {{ demo?: boolean }} [options]
 * @returns {string}
 */
export function runLineup(live, { demo = false } = {}) {
  const all = demo ? [] : lineups(live.runs);
  if (!all.length) return '';
  const id = escape(live.id);
  const context = { now: live.now, several: all.length > 1 };
  const draw = list => `<ul class="rl-list">${list.map(lineup => card(lineup, context)).join('')}</ul>`;
  const rest = all.slice(shownLineups);
  const older = rest.length ? `<details class="rl-more" id="rl-more-${id}"><summary>${escape(`${rest.length} more ${rest.length === 1 ? 'combination' : 'combinations'}`)}</summary>${draw(rest)}</details>` : '';
  return `<section class="rl" aria-labelledby="rl-title-${id}"><h2 class="rl-title" id="rl-title-${id}">${all.some(lineup => lineup.working) ? 'Who is at work' : 'Who did the work'}</h2>${draw(all.slice(0, shownLineups))}${older}</section>`;
}
