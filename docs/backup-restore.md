# Backing up, upgrading, and restoring

Decidarr upgrades do not run in place.
Each upgrade is a fresh install: back up the old install's database and configuration, install the new version from a clean checkout, complete setup, then restore the backup.

This replaced the old in-place `git pull && docker compose up -d --build` upgrade flow.

## Why

A fresh install avoids the risk of an in-place upgrade leaving old and new schema data mixed together.
It also gives you a clean rollback path: the old install's data is never touched until you have verified the restore.

## Step by step

### 1. Back up the old install

From a new checkout of this repository (the old install's checkout does not need to have `scripts/backup.sh`):

```bash
scripts/backup.sh /path/to/old-install /path/to/backup-dir
```

- `/path/to/old-install` is the old install's directory: wherever its `docker-compose.yml` and `.env` live.
  Its `mongo` service must still be running.
  The new version does not need to be running yet, and does not need to exist on that machine at all.
- `/path/to/backup-dir` is created for the backup.
  It must not already exist; the command refuses to overwrite an earlier backup.

The backup contains a gzip `mongodump` archive of the database and a copy of the old `.env`.
It is created readable only by its own owner.

**The backup contains secrets** (API keys and the old `DECIDARR_SECRET`, in `.env`).
Store it somewhere as private as the install itself.

Keep the old install's data (its container and volume) in place until you have verified the restore below.
Do not run `docker compose down -v` on it first; that deletes its database volume.

### 2. Install fresh and complete setup

Follow the normal [Installation](../README.md#installation) steps for the new version, in a new directory with a new `.env`.
Complete the setup wizard.

### 3. Restore the backup

```bash
scripts/restore.sh /path/to/backup-dir /path/to/new-install
```

- `/path/to/backup-dir` is the backup made in step 1.
- `/path/to/new-install` is the new install's directory (defaults to the current directory).

This validates the backup before changing anything, asks for explicit confirmation (`--yes` skips the prompt for scripted use), then:

1. Stops the app container.
2. Replaces the fresh database with the backup's, so no fresh-only data survives.
3. Replaces `.env` with the backup's `.env`, after keeping a copy of the fresh install's own `.env` (`.env.pre-restore.<timestamp>`, never deleted automatically).
4. Starts the app container, which runs its normal startup migrations against the restored data.

If any step fails, the backup itself is never modified, and the command does not print a success message.

### 4. Verify

Open the app and confirm your users, preferences, watch history, settings and integrations are back.
Once you are satisfied, you can remove the old install.

## What happens to your data

- Users, preferences, watched history, settings and stored integration credentials from the old install work after the restore, re-encrypted as needed by the startup migration.
- A credential the migration cannot read (see below) is kept, never wiped, and listed under Settings > Integrations for re-entry.
- Old spin history that had no owner on an install that already had an Admin stays unowned; the restore does not reassign it.
- Any Tautulli play stored before it could be verified against your own Plex user id is permanently dropped during the restore, exactly as it would be on an in-place upgrade.
  One you marked watched by hand is kept as your own manual mark.

## If the old `.env` is missing something v2 needs

Stored credentials are encrypted using `DECIDARR_SECRET`.
Restoring `.env` keeps that secret so the restored credentials stay readable, which is why the restore replaces the whole file rather than merging values into the fresh one.

If the old `.env` has no `DECIDARR_SECRET`, or one shorter than 32 characters, the app refuses to start after the restore (the same rule a fresh install must meet).
Generate one (`openssl rand -hex 32`), add it to the restored `.env`, and start the app again.
Existing credentials were encrypted under whatever the old value was (if any), so a credential that cannot be decrypted with the new secret is kept and reported for re-entry, same as any other unreadable credential.
