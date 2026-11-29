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

set -Eeuo pipefail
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
BACKUP_VOLUME_FILE="$BACKUP_DIR/mongo-volume.id"

if [ ! -f "$ARCHIVE" ] || [ ! -f "$BACKUP_ENV" ] || [ ! -f "$BACKUP_VOLUME_FILE" ]; then
  echo "error: $BACKUP_DIR does not look like a backup.sh backup (missing mongo.archive.gz, .env, or mongo-volume.id)" >&2
  exit 1
fi

if [ ! -f "$INSTALL_DIR/docker-compose.yml" ] || [ ! -f "$INSTALL_DIR/.env" ]; then
  echo "error: $INSTALL_DIR is not a Decidarr install directory (missing docker-compose.yml or .env)" >&2
  exit 1
fi

FRESH_MONGO_CID=$(docker compose --project-directory "$INSTALL_DIR" ps -q mongo)
if [ -z "$FRESH_MONGO_CID" ]; then
  echo "error: the fresh install's mongo service is not running; start it first (docker compose up -d mongo)" >&2
  exit 1
fi

# Resolved once, from the already-running containers, before anything in this
# install's own .env can be replaced. Every later `docker compose` call in this
# script is pinned to this project, so restoring .env (which may carry a
# COMPOSE_PROJECT_NAME from the OLD install) can never redirect a later command
# at a different project.
PROJECT=$(docker inspect "$FRESH_MONGO_CID" --format '{{ index .Config.Labels "com.docker.compose.project" }}')
compose() {
  docker compose --project-directory "$INSTALL_DIR" -p "$PROJECT" "$@"
}

FRESH_VOLUME=$(docker inspect "$FRESH_MONGO_CID" --format '{{ range .Mounts }}{{ if eq .Destination "/data/db" }}{{ .Name }}{{ end }}{{ end }}')
BACKUP_VOLUME=$(cat "$BACKUP_VOLUME_FILE")
if [ -z "$FRESH_VOLUME" ]; then
  echo "error: could not determine the fresh install's mongo /data/db volume" >&2
  exit 1
fi
if [ "$FRESH_VOLUME" = "$BACKUP_VOLUME" ]; then
  echo "error: this install's database volume ($FRESH_VOLUME) is the SAME volume the backup was taken from." >&2
  echo "This is not a fresh install (its directory or COMPOSE_PROJECT_NAME reuses the old one's), so restoring" >&2
  echo "here would restore the old data on top of itself. Use a differently-named directory (or a distinct" >&2
  echo "COMPOSE_PROJECT_NAME) for the fresh install. Nothing was changed." >&2
  exit 1
fi

# The fresh install's own COMPOSE_PROJECT_NAME (if it set one, to get a project name
# other than the one its directory would default to), captured before .env is
# touched, so restoring .env can never drop it and leave a later plain `docker
# compose` command resolving to a different project (and so a different volume).
FRESH_PROJECT_NAME_LINE=$(grep -E '^COMPOSE_PROJECT_NAME=' "$INSTALL_DIR/.env" || true)

BACKUP_SECRET_LINES=$(grep -E '^DECIDARR_SECRET=' "$BACKUP_ENV" || true)
BACKUP_SECRET=$(printf '%s\n' "$BACKUP_SECRET_LINES" | tail -n1)
BACKUP_SECRET=${BACKUP_SECRET#DECIDARR_SECRET=}
if [ -z "$BACKUP_SECRET" ] || [ ${#BACKUP_SECRET} -lt 32 ]; then
  echo "error: the backup's .env has no DECIDARR_SECRET of at least 32 characters." >&2
  echo "The app refuses to start without one. Add a DECIDARR_SECRET to $BACKUP_ENV (openssl rand -hex 32)" >&2
  echo "and run restore.sh again; credentials encrypted under the old secret, if any, are reported for" >&2
  echo "re-entry rather than lost. Nothing was changed." >&2
  exit 1
fi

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

if ! compose exec -T mongo mongorestore --archive --gzip --dryRun --stopOnError < "$ARCHIVE" >/dev/null 2>&1; then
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

report_failure() {
  echo >&2
  echo "error: restore failed after the fresh database was dropped. The fresh install is now in a" >&2
  echo "partial state and must NOT be treated as working. The backup at $BACKUP_DIR is intact and was" >&2
  echo "not modified. Fix the error above and run restore.sh again; it is safe to re-run." >&2
}
trap report_failure ERR

echo "Stopping the app..."
compose stop decidarr

echo "Dropping the fresh install's databases so no fresh-only data survives the restore..."
compose exec -T mongo mongosh --quiet --eval '
  db.adminCommand("listDatabases").databases
    .map(d => d.name)
    .filter(name => !["admin", "config", "local"].includes(name))
    .forEach(name => db.getSiblingDB(name).dropDatabase());
' >/dev/null

echo "Restoring the database..."
compose exec -T mongo mongorestore --archive --gzip --stopOnError < "$ARCHIVE"

echo "Restoring configuration..."
FRESH_ENV_BACKUP="$INSTALL_DIR/.env.pre-restore.$(date +%s)"
cp "$INSTALL_DIR/.env" "$FRESH_ENV_BACKUP"
chmod 600 "$FRESH_ENV_BACKUP"
# The old install's COMPOSE_PROJECT_NAME (if any) is dropped: this install keeps
# its OWN project identity, captured above, never the old one's.
grep -v -E '^COMPOSE_PROJECT_NAME=' "$BACKUP_ENV" > "$INSTALL_DIR/.env" || true
if [ -n "$FRESH_PROJECT_NAME_LINE" ]; then
  printf '%s\n' "$FRESH_PROJECT_NAME_LINE" >> "$INSTALL_DIR/.env"
fi
chmod 600 "$INSTALL_DIR/.env"

echo "Starting the app..."
# --force-recreate: an unchanged .env/image would otherwise just restart the SAME
# container, keeping any earlier run's log lines (including a stale "Migration error
# during connection") around for the log check below to find, failing a rerun forever
# after the underlying problem is actually fixed.
compose up -d --force-recreate decidarr

echo "Waiting for the app to come up..."
APP_CID=$(compose ps -q decidarr)
UP=0
for _ in $(seq 1 60); do
  if docker exec "$APP_CID" node -e "fetch('http://127.0.0.1:3000/api/settings/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
    UP=1
    break
  fi
  sleep 1
done
if [ "$UP" -ne 1 ]; then
  echo >&2
  echo "error: the app did not answer after starting. Check its logs (docker compose logs decidarr)." >&2
  echo "The fresh install's previous .env was kept at $FRESH_ENV_BACKUP. The backup at $BACKUP_DIR is intact." >&2
  exit 1
fi

# The app answering 200 does not by itself mean the data upgrade succeeded: src/lib/db.ts
# logs a migration failure and carries on rather than fail the request. Captured into a
# variable first, then matched in-process (no grep -q on a live pipe from `compose logs`,
# which can exit early and leave the pipeline's exit status misleading under pipefail).
APP_LOGS=$(compose logs decidarr 2>&1)
if [[ "$APP_LOGS" == *"Migration error during connection"* ]]; then
  echo >&2
  echo "error: the app is answering, but its startup migration failed (see 'Migration error" >&2
  echo "during connection' in: docker compose logs decidarr). The restored data may not be in" >&2
  echo "the current format. The fresh install's previous .env was kept at $FRESH_ENV_BACKUP." >&2
  echo "The backup at $BACKUP_DIR is intact." >&2
  exit 1
fi

trap - ERR
echo
echo "Restore complete."
echo "The fresh install's previous configuration was kept at $FRESH_ENV_BACKUP (not deleted; it holds secrets, keep it private)."
echo "Check the app's logs: credentials encrypted under a different DECIDARR_SECRET than the restored"
echo ".env, or settings the restored .env lacks, are reported there and in Settings > Integrations for"
echo "re-entry; nothing is silently lost."
