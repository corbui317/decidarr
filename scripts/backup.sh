#!/usr/bin/env bash
# Backs up an existing Decidarr Docker Compose install: the MongoDB database
# (mongodump archive, gzip) and its .env configuration.
#
# Run this against the OLD install, before starting the new version. It drives
# `docker compose` against that install's own `mongo` service, so it works even
# when the old install's checkout has no copy of this script.
#
# Usage: scripts/backup.sh <old-install-dir> <backup-dir>
#
#   old-install-dir  Path to the old install's docker-compose.yml and .env
#                     (the directory you normally run `docker compose` from).
#   backup-dir        Path to create for the backup. Must not already exist.
#
# The backup directory is created with permissions restricted to its owner,
# and never overwrites an earlier backup.

set -euo pipefail
umask 077

usage() {
  echo "Usage: $0 <old-install-dir> <backup-dir>" >&2
  exit 1
}

[ "${1:-}" ] && [ "${2:-}" ] || usage

OLD_DIR=$1
BACKUP_DIR=$2

if [ ! -f "$OLD_DIR/docker-compose.yml" ]; then
  echo "error: $OLD_DIR/docker-compose.yml not found; pass the old install's directory" >&2
  exit 1
fi

if [ ! -f "$OLD_DIR/.env" ]; then
  echo "error: $OLD_DIR/.env not found; pass the old install's directory" >&2
  exit 1
fi

if [ -e "$BACKUP_DIR" ]; then
  echo "error: $BACKUP_DIR already exists; refusing to overwrite an earlier backup" >&2
  exit 1
fi

compose() {
  docker compose --project-directory "$OLD_DIR" "$@"
}

if ! compose ps --status running mongo 2>/dev/null | grep -q mongo; then
  echo "error: the old install's mongo service is not running; start it first (docker compose up -d mongo)" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
cleanup_on_failure() {
  status=$?
  if [ $status -ne 0 ]; then
    rm -rf "$BACKUP_DIR"
    echo "error: backup failed; removed the incomplete backup directory" >&2
  fi
  exit $status
}
trap cleanup_on_failure EXIT

ARCHIVE="$BACKUP_DIR/mongo.archive.gz"
DUMP_LOG="$BACKUP_DIR/mongodump.log"

MONGODB_URI=$(grep -E '^MONGODB_URI=' "$OLD_DIR/.env" | tail -n1 | cut -d= -f2-)
DB_NAME=$(echo "${MONGODB_URI:-mongodb://mongo:27017/decidarr}" | sed -E 's#.*/([^/?]+).*#\1#')
DB_NAME=${DB_NAME:-decidarr}

echo "Backing up the database..."
compose exec -T mongo mongodump --archive --gzip --db="$DB_NAME" > "$ARCHIVE" 2> "$DUMP_LOG" || {
  cat "$DUMP_LOG" >&2
  echo "error: mongodump failed" >&2
  exit 1
}

if ! gzip -t "$ARCHIVE" 2>/dev/null; then
  echo "error: database backup is not a valid gzip archive (partial or empty dump)" >&2
  exit 1
fi

DUMPED_COLLECTIONS=$(grep -c 'done dumping' "$DUMP_LOG" || true)
if [ "$DUMPED_COLLECTIONS" -eq 0 ]; then
  echo "error: database '$DB_NAME' has no collections; refusing to report success for an empty backup" >&2
  exit 1
fi
rm -f "$DUMP_LOG"

echo "Backing up configuration..."
cp "$OLD_DIR/.env" "$BACKUP_DIR/.env"

chmod 600 "$ARCHIVE" "$BACKUP_DIR/.env"
chmod 700 "$BACKUP_DIR"

trap - EXIT
echo "Backup complete: $BACKUP_DIR"
echo "This backup contains secrets (your .env). Keep it private and keep the old install's data until the restore is verified."
