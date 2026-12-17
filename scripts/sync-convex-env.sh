#!/usr/bin/env bash
# Uploads the variables from .env.convex to the configured Convex deployment.
# Skips blank lines, comments and variables without a value.
set -euo pipefail
cd "$(dirname "$0")/.."
# "|| [[ -n $key ]]" also processes a last line without a trailing newline.
while IFS='=' read -r key value || [[ -n "$key" ]]; do
  [[ -z "${key// }" || "$key" =~ ^# ]] && continue
  if [[ -z "$value" ]]; then echo "skip  $key (empty)"; continue; fi
  npx convex env set "$key" "$value" >/dev/null && echo "set   $key"
done < .env.convex
