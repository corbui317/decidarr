#!/usr/bin/env bash
# Restores a backup made by scripts/backup.sh into a fresh Decidarr install,
# after that fresh install's setup wizard is complete.
#
# This REPLACES the fresh install's database and configuration with the
# backup's. It is destructive to the fresh install's data; the backup itself
# is never modified or deleted.
#
# Usage: scripts/restore.sh <backup-dir> [install-dir]
#
#   backup-dir   Path to a backup created by scripts/backup.sh.
#   install-dir  Path to the fresh install's docker-compose.yml and .env.
#                Defaults to the current directory.
#
# Pass --yes to skip the interactive confirmation prompt (for scripted or CI
# use); this still counts as explicit confirmation because it is passed
# deliberately on the command line.

set -euo pipefail
umask 077

usage() {
  echo "Usage: $0 <backup-dir> [install-dir] [--yes]" >&2
  exit 1
}

CONFIRMED=0
ARGS=()
for arg in "$@"; do
  case "$arg" in
    --yes) CONFIRMED=1 ;;
    *) ARGS+=("$arg") ;;
  esac
done

[ "${ARGS[0]:-}" ] || usage
BACKUP_DIR=${ARGS[0]}
INSTALL_DIR=${ARGS[1]:-.}

ARCHIVE="$BACKUP_DIR/mongo.archive.gz"
BACKUP_ENV="$BACKUP_DIR/.env"

if [ ! -f "$ARCHIVE" ] || [ ! -f "$BACKUP_ENV" ]; then
  echo "error: $BACKUP_DIR does not look like a backup.sh backup (missing mongo.archive.gz or .env)" >&2
  exit 1
fi

if [ ! -f "$INSTALL_DIR/docker-compose.yml" ] || [ ! -f "$INSTALL_DIR/.env" ]; then
  echo "error: $INSTALL_DIR is not a Decidarr install directory (missing docker-compose.yml or .env)" >&2
  exit 1
fi

compose() {
  docker compose --project-directory "$INSTALL_DIR" "$@"
}

echo "Validating backup..."
if ! gzip -t "$ARCHIVE" 2>/dev/null; then
  echo "error: $ARCHIVE is not a valid gzip archive; the backup is unusable. Nothing was changed." >&2
  exit 1
fi

ARCHIVE_BYTES=$(wc -c < "$ARCHIVE" | tr -d ' ')
if [ "$ARCHIVE_BYTES" -lt 100 ]; then
  echo "error: $ARCHIVE is suspiciously small ($ARCHIVE_BYTES bytes); the backup looks partial or empty. Nothing was changed." >&2
  exit 1
fi

if ! compose ps --status running mongo 2>/dev/null | grep -q mongo; then
  echo "error: the fresh install's mongo service is not running; start it first (docker compose up -d mongo)" >&2
  exit 1
fi

if ! compose exec -T mongo mongorestore --archive --gzip --dryRun < "$ARCHIVE" >/dev/null 2>&1; then
  echo "error: the backup archive failed a dry-run restore; it looks corrupt. Nothing was changed." >&2
  exit 1
fi

echo
echo "This will PERMANENTLY REPLACE the fresh install's database and configuration"
echo "at $INSTALL_DIR with the backup at $BACKUP_DIR."
echo "Keep the old install's data until you have verified this restore."
echo

if [ "$CONFIRMED" -ne 1 ]; then
  read -r -p "Type 'restore' to continue: " reply
  if [ "$reply" != "restore" ]; then
    echo "Aborted; nothing was changed." >&2
    exit 1
  fi
fi

echo "Stopping the app..."
compose stop decidarr

MONGODB_URI=$(grep -E '^MONGODB_URI=' "$INSTALL_DIR/.env" | tail -n1 | cut -d= -f2-)
DB_NAME=$(echo "${MONGODB_URI:-mongodb://mongo:27017/decidarr}" | sed -E 's#.*/([^/?]+).*#\1#')
DB_NAME=${DB_NAME:-decidarr}

echo "Dropping the fresh database ($DB_NAME) so no fresh-only data survives the restore..."
compose exec -T mongo mongosh --quiet --eval "db.getSiblingDB('$DB_NAME').dropDatabase()" >/dev/null

echo "Restoring the database..."
compose exec -T mongo mongorestore --archive --gzip < "$ARCHIVE"

echo "Restoring configuration..."
FRESH_ENV_BACKUP="$INSTALL_DIR/.env.pre-restore.$(date +%s)"
cp "$INSTALL_DIR/.env" "$FRESH_ENV_BACKUP"
chmod 600 "$FRESH_ENV_BACKUP"
cp "$BACKUP_ENV" "$INSTALL_DIR/.env"

echo "Starting the app..."
compose up -d decidarr

echo
echo "Restore complete."
echo "The fresh install's previous configuration was kept at $FRESH_ENV_BACKUP (not deleted)."
echo "Check the app's logs: credentials encrypted under a different DECIDARR_SECRET than the restored"
echo ".env, or settings the restored .env lacks (for example a missing or too short DECIDARR_SECRET),"
echo "are reported there and in Settings > Integrations for re-entry; nothing is silently lost."
