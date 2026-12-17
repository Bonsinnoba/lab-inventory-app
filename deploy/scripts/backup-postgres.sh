#!/usr/bin/env bash
set -euo pipefail
umask 077

ROOT="${1:-./backups}"
LEVEL="${LABOS_PG_DUMP_COMPRESSION:-3}"
[[ "$LEVEL" =~ ^[1-9]$ ]] || { echo "LABOS_PG_DUMP_COMPRESSION must be 1–9" >&2; exit 2; }
mkdir -p "$ROOT"
ROOT="$(cd "$ROOT" && pwd -P)"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
STAGING="$(mktemp -d "$ROOT/.labos-postgres-$STAMP.XXXXXX")"
trap 'rm -f -- "$STAGING/archive.dump" "$STAGING/archive.sha256"; rmdir -- "$STAGING"' EXIT
NONCE="${STAGING##*.}"
NAME="labos-postgres-$STAMP-$NONCE.dump"
FILE="$ROOT/$NAME"

cd "$(dirname "$0")/.."
[[ -f .env.production ]] || { echo "Missing deploy/.env.production"; exit 1; }

echo "Creating PostgreSQL backup: $FILE"
docker compose --env-file .env.production exec -T db \
  sh -c 'pg_dump --format=custom --compress="$1" --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' backup "$LEVEL" > "$STAGING/archive.dump"

# Decode the full archive without connecting to a restore database.
docker compose --env-file .env.production exec -T db \
  pg_restore --file=/dev/null < "$STAGING/archive.dump"
SHA="$(sha256sum < "$STAGING/archive.dump")"
printf '%s  %s\n' "${SHA%% *}" "$NAME" > "$STAGING/archive.sha256"
mv -- "$STAGING/archive.sha256" "$FILE.sha256"
mv -- "$STAGING/archive.dump" "$FILE"
echo "Backup complete and archive readable: $FILE"
