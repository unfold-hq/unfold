const reasons = {
  no_target: 'nothing of yours is connected to it',
  channel_off: 'this installation does not offer it any more',
  too_old: 'the notices waited more than 24 hours',
  not_public: 'its address is not a public one',
  not_configured: 'this installation does not offer it any more',
  http_429: 'it gets more messages than it accepts',
  slack_ratelimited: 'it gets more messages than it accepts',
};
const unreachable = /^(E[A-Z_]+|request_failed|send_failed|timeout|http_408)$/;
const refused = /^(http_40[13]|slack_(invalid_auth|not_authed|token_revoked|token_expired|account_inactive|missing_scope))$/;
const untrusted = /CERT|SIGNATURE/;

/**
 * Why notices on a channel do not arrive, to end a sentence that names the channel.
 * @param {string} reason
 * @returns {string}
 */
export function whyNotSent(reason) {
  if (Object.hasOwn(reasons, reason)) return reasons[reason];
  if (refused.test(reason)) return 'it refuses Unfold';
  if (untrusted.test(reason)) return 'Unfold does not trust its certificate';
  if (/^http_5\d\d$/.test(reason)) return 'it answers with an error';
  if (/^http_\d+$/.test(reason)) return `it answers with HTTP ${reason.slice('http_'.length)}`;
  if (unreachable.test(reason)) return 'Unfold cannot reach it';
  return `it answers ${reason.replace(/^slack_/, '')}`;
}

/**
 * What an administrator checks first when a channel carries nothing.
 * @param {string} reason
 * @returns {string}
 */
export function whatToCheck(reason) {
  if (refused.test(reason)) return 'Check the token or keys that Unfold uses for it.';
  if (unreachable.test(reason)) return 'Check that it runs and that Unfold can connect to it.';
  return 'Check the channel in Unfold’s settings.';
}
