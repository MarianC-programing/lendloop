#!/usr/bin/env bash
# Imports the three exported workflows into the local n8n container and publishes them.
set -euo pipefail
cd "$(dirname "$0")"

for file in workflows/*.json; do
  name=$(basename "$file")
  echo "Importing $name"
  docker compose exec -T n8n n8n import:workflow --input="/workflows/$name"
done

for file in workflows/*.json; do
  id=$(node -p "require('./$file').id")
  echo "Publishing $id"
  docker compose exec -T n8n n8n publish:workflow --id="$id"
done
