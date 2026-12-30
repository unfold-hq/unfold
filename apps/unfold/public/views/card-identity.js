import { state, onForget, disconnect } from '../core/state.js';
import { api } from '../core/api.js';
import { notify, announce } from '../core/dom.js';
import { button, card, chip, cluster, field, form, note, stack } from '../components/index.js';
import { failureOf } from '../core/failure.js';
import { notReadYet, renderSettings } from './settings-page.js';

const view = { identity: null, suggestions: [], error: null };
onForget(() => Object.assign(view, { identity: null, suggestions: [], error: null }));

/** Splits what a person typed into logins: commas, spaces and new lines separate them. */
export function parseLogins(text) {
  return [...new Set(String(text ?? '').split(/[\s,]+/).map(login => login.trim()).filter(Boolean))];
}

function whoNames(identity) {
  if (!identity.mapped) return 'These logins only find cards to collect. They never attribute a card to you or give you any say over it; an administrator maps the login that does.';
  const source = state.bootstrap?.mode === 'demo' ? 'the demo’s login' : 'mapped to you by an administrator';
  return `${identity.mapped} is ${source}. Only that login can name you as a card’s steward. The logins you add here only find cards to collect: they never attribute a card to you or give you any say over it.`;
}

function loginsCard(identity) {
  const added = identity.declared.filter(login => login !== identity.mapped);
  const chips = [identity.mapped ? chip({ label: identity.mapped, icon: 'shield', title: 'Names you as a card’s steward' }) : '', ...added.map(login => chip({ label: login, icon: 'user' }))].filter(Boolean);
  const suggestions = view.suggestions.filter(login => !identity.logins.includes(login.toLowerCase()));
  return card({ id: 'identity', title: 'Card logins', subtitle: 'Unfold finds your copies of Run cards by these logins on each card’s roster.', body: stack([
    chips.length ? cluster(chips) : '<p>No logins yet, so your binder is empty.</p>',
    form({ name: 'card-identity', fields: field({ id: 'card-logins', name: 'logins', label: 'Your other forge and tracker logins', autocomplete: 'off', spellcheck: false, value: identity.declared.join(', '), hint: 'Separate them with commas or spaces, up to 10. Use the names a card’s roster shows: who merged, reviewed or carried the ticket.' }), actions: [
      button({ type: 'submit', label: 'Save logins', variant: 'primary' }),
      ...suggestions.map(login => button({ label: `Add ${login}`, icon: 'plus', variant: 'ghost', action: 'card-login-add', data: { login }, title: 'From your linked accounts' })),
    ] }),
    note({ icon: 'info', text: whoNames(identity) }),
  ]) });
}

function renderIdentity() {
  const content = view.identity ? loginsCard(view.identity) : notReadYet({ error: view.error, title: 'Could not read your card logins', retry: 'card-logins-retry' });
  const privacy = note({ icon: 'lock', text: 'Your binder and packs are private: they are read with your own sign-in, and no one else, an administrator included, can open them. Team pages show Team totals only.' });
  renderSettings([content, privacy], { title: 'Card logins', subtitle: 'Which forge and tracker accounts are yours, for your binder and packs.' });
}

async function enterIdentity() {
  disconnect(); state.session = null; state.view = 'card-identity';
  view.error = null;
  renderIdentity();
  try {
    const [identity, links] = await Promise.all([api('/api/me/card-identity'), api('/api/links').catch(() => ({ links: [] }))]);
    view.identity = identity;
    view.suggestions = [...new Set((links.links ?? []).map(link => link.login).filter(login => typeof login === 'string' && login))];
  } catch (error) { if (error.status !== 401) view.error = failureOf(error); }
  if (state.view === 'card-identity') renderIdentity();
}

async function save(logins) {
  view.identity = await api('/api/me/card-identity', { method: 'PUT', body: JSON.stringify({ logins }) });
  renderIdentity();
  announce(logins.length ? `Saved ${logins.length === 1 ? 'one login' : `${logins.length} logins`}` : 'Logins cleared');
  notify('Card logins saved. Your binder uses them now.');
}

/** Card logins (`#settings/cards`): the person's own forge and tracker logins, which find their card copies for the binder and packs. */
export default {
  id: 'card-identity',
  match: hash => hash === 'settings/cards' ? {} : null,
  enter: enterIdentity,
  render: renderIdentity,
  forms: { 'card-identity': data => save(parseLogins(data.logins)) },
  actions: { 'card-logins-retry': enterIdentity, 'card-login-add': element => save([...(view.identity?.declared ?? []), element.dataset.login]) },
};
