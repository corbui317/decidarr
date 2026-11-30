#!/usr/bin/env bash
# Backs up an existing Decidarr Docker Compose install: its whole MongoDB
# instance (mongodump archive, gzip) and its .env configuration.
#
# Run this against the OLD install, before starting the new version. It drives
# `docker compose` against that install's own `mongo` service, so it works even
# when the old install's checkout has no copy of this script.
#
# For a consistent snapshot, stop the app first (keep mongo running):
#   docker compose stop decidarr
#
# Usage: scripts/backup.sh <old-install-dir> <backup-dir>
#
#   old-install-dir  Path to the old install's docker-compose.yml and .env
#                     (the directory you normally run `docker compose` from).
#   backup-dir        Path to create for the backup. Must not already exist.
#
# The backup directory is created with permissions restricted to its owner,
# and never overwrites an earlier backup. Keep it outside any git checkout;
# it holds your .env, including every secret in it.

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

MONGO_CID=$(docker compose --project-directory "$OLD_DIR" ps -q mongo)
if [ -z "$MONGO_CID" ]; then
  echo "error: the old install's mongo service is not running; start it first (docker compose up -d mongo)" >&2
  exit 1
fi

# Pin the project for the rest of this run to whatever the already-running mongo
# container actually belongs to, so nothing here depends on re-deriving it from
# .env (which may set COMPOSE_PROJECT_NAME, or may not match the default at all).
PROJECT=$(docker inspect "$MONGO_CID" --format '{{ index .Config.Labels "com.docker.compose.project" }}')
compose() {
  docker compose --project-directory "$OLD_DIR" -p "$PROJECT" "$@"
}

# The volume actually holding the data, not a name guessed from the directory;
# recorded so restore.sh can refuse to restore on top of the install it came from.
MONGO_VOLUME=$(docker inspect "$MONGO_CID" --format '{{ range .Mounts }}{{ if eq .Destination "/data/db" }}{{ .Name }}{{ end }}{{ end }}')
if [ -z "$MONGO_VOLUME" ]; then
  echo "error: could not determine the mongo service's /data/db volume" >&2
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

echo "Backing up the database..."
# No --db: this dumps every database on the instance (except mongodump's own
# always-excluded "local"), so nothing is lost even if the app's database name
# ever changes. Decidarr's mongo service holds nothing else.
compose exec -T mongo mongodump --archive --gzip > "$ARCHIVE" 2> "$DUMP_LOG" || {
  cat "$DUMP_LOG" >&2
  echo "error: mongodump failed" >&2
  exit 1
}

if ! gzip -t "$ARCHIVE" 2>/dev/null; then
  echo "error: database backup is not a valid gzip archive (partial or empty dump)" >&2
  exit 1
fi

# "admin.system.version" alone (every instance has it, even an empty one) does
# not count as real data.
DUMPED_COLLECTIONS=$(grep -c 'done dumping' "$DUMP_LOG" 2>/dev/null || true)
NON_SYSTEM_COLLECTIONS=$(grep 'done dumping' "$DUMP_LOG" | grep -vcE 'done dumping `(admin|config)\.' || true)
if [ "${DUMPED_COLLECTIONS:-0}" -eq 0 ] || [ "${NON_SYSTEM_COLLECTIONS:-0}" -eq 0 ]; then
  echo "error: the database has no application data; refusing to report success for an empty backup" >&2
  exit 1
fi
rm -f "$DUMP_LOG"

echo "Backing up configuration..."
cp "$OLD_DIR/.env" "$BACKUP_DIR/.env"
echo "$MONGO_VOLUME" > "$BACKUP_DIR/mongo-volume.id"
echo "$PROJECT" > "$BACKUP_DIR/project-name.txt"

chmod 600 "$ARCHIVE" "$BACKUP_DIR/.env" "$BACKUP_DIR/mongo-volume.id" "$BACKUP_DIR/project-name.txt"
chmod 700 "$BACKUP_DIR"

trap - EXIT
echo "Backup complete: $BACKUP_DIR"
echo "This backup contains secrets (your .env). Keep it private, and keep it outside any git checkout."
echo "Keep the old install's containers and volume in place (do not run 'docker compose down -v') until the restore is verified."
