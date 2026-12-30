/** Explains a `link_error` code returned from a provider's authorization page. */
export function linkFailure(code) {
  if (code === 'exchange_401') return 'The provider refused the exchange. For GitLab that means the application is marked Confidential: edit it, untick Confidential, and link again.';
  if (code === 'link_state') return 'The link attempt expired or was started elsewhere. Start it again from this page.';
  if (code === 'access_denied') return 'You declined the authorization at GitLab.';
  return `Linking GitLab failed: ${code}.`;
}
