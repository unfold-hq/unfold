#!/usr/bin/env sh
set -eu

newest_tag() {
  git describe --tags --abbrev=0 --first-parent --match "$1[0-9]*" HEAD 2>/dev/null || true
}

unreleased_commits() {
  tag=$(newest_tag "$1")
  shift
  git rev-list --count "${tag:+$tag..}HEAD" -- "$@"
}

emit() {
  printf '%s=%s\n' "$1" "$2"
  if [ -n "${GITHUB_OUTPUT:-}" ]; then printf '%s=%s\n' "$1" "$2" >> "$GITHUB_OUTPUT"; fi
}

pending() {
  application=$(unreleased_commits unfold-v apps/unfold)
  site=$(unreleased_commits unfold-site-v apps/site)
  echo "Commits since the last release tag: $application for Unfold, $site for the site."
  emit sha "$(git rev-parse HEAD)"
  if [ "$application" -gt 0 ]; then emit unfold_pending true; else emit unfold_pending false; fi
  if [ "$site" -gt 0 ]; then emit site_pending true; else emit site_pending false; fi
  if [ "$application" -gt 0 ] || [ "$site" -gt 0 ]; then emit unreleased true; else emit unreleased false; fi
}

passed_push_checks() {
  gh api "repos/$GITHUB_REPOSITORY/actions/workflows/on_source_change.yml/runs?head_sha=$1&branch=development&event=push&status=success&per_page=1" --jq .total_count
}

checked() {
  head=${1:?usage: scripts/release-train.sh checked <the commit to release>}
  runs=$(passed_push_checks "$head") || runs=unknown
  case "$runs" in
    ''|*[!0-9]*) echo "GitHub did not say whether the push check passed on $head, so the train runs the checks."; emit checked false ;;
    0) echo "No push check passed on $head, so the train runs the checks."; emit checked false ;;
    *) echo "The push check passed on $head, so the train does not repeat it."; emit checked true ;;
  esac
}

current() {
  checked=${1:?usage: scripts/release-train.sh current <the commit the checks passed>}
  if [ "$(git rev-parse --verify --quiet "$checked^{commit}" || true)" = "$(git rev-parse HEAD)" ]; then
    emit current true
  else
    echo "development moved past $checked, the commit the checks passed. The next release train releases the newer head."
    emit current false
  fi
}

case "${1:-}" in
  pending) pending ;;
  checked) shift; checked "$@" ;;
  current) shift; current "$@" ;;
  *) echo "usage: scripts/release-train.sh pending | checked <commit> | current <commit>" >&2; exit 2 ;;
esac
