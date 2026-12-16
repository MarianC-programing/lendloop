#!/usr/bin/env bash
# Sube las variables de .env.convex al deployment de Convex configurado.
# Ignora líneas vacías, comentarios y variables sin valor.
set -euo pipefail
cd "$(dirname "$0")/.."
while IFS='=' read -r key value; do
  [[ -z "${key// }" || "$key" =~ ^# ]] && continue
  if [[ -z "$value" ]]; then echo "skip  $key (vacío)"; continue; fi
  npx convex env set "$key" "$value" >/dev/null && echo "set   $key"
done < .env.convex
