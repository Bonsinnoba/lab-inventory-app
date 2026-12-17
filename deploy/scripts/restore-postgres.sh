#!/usr/bin/env bash
set -euo pipefail

DUMP="${1:?Usage: restore-postgres.sh <dump-file>}"
if [[ ! -f "$DUMP" ]]; then
  echo "Dump not found: $DUMP"
  exit 1
fi
DIR="$(cd "$(dirname -- "$DUMP")" && pwd -P)"
DUMP="$DIR/$(basename -- "$DUMP")"

cd "$(dirname "$0")/.."
[[ -f .env.production ]] || { echo "Missing deploy/.env.production"; exit 1; }

if [[ -f "$DUMP.sha256" ]]; then
  EXPECTED="$(awk 'NR == 1 { print $1 }' "$DUMP.sha256")"
  ACTUAL="$(sha256sum < "$DUMP")"
  [[ "$EXPECTED" =~ ^[[:xdigit:]]{64}$ && "${EXPECTED,,}" == "${ACTUAL%% *}" ]] ||
    { echo "Backup checksum does not match: $DUMP" >&2; exit 1; }
fi
docker compose --env-file .env.production exec -T db pg_restore --file=/dev/null < "$DUMP"

echo "WARNING: this replaces data in the target database."
echo "Stop LabOS writes before continuing."
read -r -p "Type RESTORE to continue: " CONFIRM
[[ "$CONFIRM" == "RESTORE" ]] || { echo "Cancelled."; exit 1; }

docker compose --env-file .env.production exec -T db \
  sh -c 'pg_restore --single-transaction --clean --if-exists --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$DUMP"

echo "Restore complete. Run the application migration command if the release requires it."
