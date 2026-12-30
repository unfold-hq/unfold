#!/usr/bin/env bash
set -euo pipefail

attempts=3
for ((attempt = 1; attempt <= attempts; attempt++)); do
  status=0
  "$@" || status=$?
  if [ "$status" -eq 0 ]; then exit 0; fi
  if [ "$attempt" -lt "$attempts" ]; then
    pause=$((attempt * ${READ_AGAIN_SECONDS:-10}))
    echo "::warning::Attempt $attempt of $attempts failed with exit code $status; trying again in $pause seconds."
    sleep "$pause"
  fi
done
exit "$status"
