# Backing up, upgrading, and restoring

Decidarr upgrades do not run in place.
Each upgrade is a fresh install: back up the old install's database and configuration, install the new version from a clean checkout, complete setup, then restore the backup.

This replaced the old in-place `git pull && docker compose up -d --build` upgrade flow.

## Why

A fresh install avoids the risk of an in-place upgrade leaving old and new schema data mixed together.
It also gives you a clean rollback path: the old install's data is never touched until you have verified the restore.

## Before you start

Keep the backup directory outside any git checkout.
It holds your `.env`, including every secret in it (API keys and `DECIDARR_SECRET`), so treat it as sensitive as the install itself.

The fresh install must be a **different directory** from the old one (or at least a different basename), or set a distinct `COMPOSE_PROJECT_NAME` for it.
Docker Compose names a project's containers, network and named volumes after the directory by default.
A fresh install that resolves to the same project name as the old one reuses the old one's volume, which is not fresh at all.
`restore.sh` refuses to restore onto a volume it recognizes as the backup's own source, but pick a distinct directory or project name from the start to avoid the problem entirely.

If you start the new install from a copy of the old `.env`, check it for `COMPOSE_PROJECT_NAME`.
A project name set there wins over the directory name, so a copied `.env` brings the old project name, and with it the old volume, into the new directory.
Set a new value (for example `COMPOSE_PROJECT_NAME=decidarr-new`) or remove the line in the new install's `.env` before its first `docker compose up`.

## Step by step

### 1. Stop the app and back up the old install

Stop the app but keep its database running, so the backup is a consistent snapshot:

```bash
cd /path/to/old-install
docker compose stop decidarr
```

From a new checkout of this repository (the old install's checkout does not need to have `scripts/backup.sh`):

```bash
scripts/backup.sh /path/to/old-install /path/to/backup-dir
```

- `/path/to/old-install` is the old install's directory: wherever its `docker-compose.yml` and `.env` live.
  Its `mongo` service must still be running.
- `/path/to/backup-dir` is created for the backup.
  It must not already exist; the command refuses to overwrite an earlier backup.

The backup contains a gzip `mongodump` archive of the whole database instance, a copy of the old `.env`, and a small file recording which Docker volume it came from (used by the safety check in step 3).
It is created readable only by its own owner.

### 2. Stop the old install, keeping its data, then install fresh

```bash
cd /path/to/old-install
docker compose down   # NOT -v: this removes the containers, not the volume
```

`docker-compose.yml` uses fixed container names, so the old containers must be removed (not merely stopped) before the new version's containers can use those same names.
`down` without `-v` keeps the named volume, so the old data is still there if you need to roll back.
Only `-v` would delete it.

Now follow the normal [Installation](../README.md#installation) steps for the new version, in a different directory (see [Before you start](#before-you-start)) with a new `.env`.
Complete the setup wizard, signing in as the Plex server owner.

If the new `.env` sets `DECIDARR_SETUP_SECRET`, the wizard asks for it as the **Setup key** before Plex sign-in.
To see the value the running app uses, run this in the new install's directory:

```bash
docker compose exec decidarr printenv DECIDARR_SETUP_SECRET
```

Wrong keys are rate limited, but the right key is always accepted, so you can still sign in after a "Too many sign-in attempts" message.

### 3. Restore the backup

```bash
scripts/restore.sh /path/to/backup-dir /path/to/new-install
```

- `/path/to/backup-dir` is the backup made in step 1.
- `/path/to/new-install` is the new install's directory (defaults to the current directory).

This checks, before changing anything, that:

- the fresh install's database volume is not the backup's own source volume (see [Before you start](#before-you-start));
- the backup's `.env` has a `DECIDARR_SECRET` of at least 32 characters, since the app refuses to start without one (see [below](#if-the-old-env-is-missing-something-v2-needs) if it does not);
- the backup archive itself is intact (a dry-run restore).

It then asks for explicit confirmation (`--yes` skips the prompt for scripted use), and only then:

1. Stops the app container.
2. Drops every database in the fresh install's MongoDB instance, so no fresh-only data survives.
3. Restores the backup's database.
4. Replaces `.env` with the backup's `.env`, after keeping a copy of the fresh install's own `.env` (`.env.pre-restore.<timestamp>`, never deleted automatically; it also holds secrets, so keep it private or remove it once you no longer need it).
5. Starts the app container, which runs its normal startup migrations against the restored data, and waits for it to actually answer before reporting success.

If any step fails, the backup itself is never modified, and the command does not print a success message; rerunning it is safe.

### 4. Verify

Open the app and confirm your users, preferences, watch history, settings and integrations are back.
Once you are satisfied, you can remove the old install's containers and volume.

### Rolling back

If the restore fails, or the restored install does not look right, the old install's data is untouched as long as you kept its volume (step 2 only ran `docker compose down`, not `down -v`).
To go back: remove the fresh install's containers and volume, return to the old install's directory, and run `docker compose up -d` there again.

## What happens to your data

- Everyone is signed out of the web app once after the restore and signs in again with Plex, exactly as on an in-place upgrade to v2.
- Users, preferences, watched history, settings and stored integration credentials from the old install work after the restore, re-encrypted as needed by the startup migration.
- A single-user install from before Decidarr had users becomes the Admin's: the Plex account that owns the configured Plex server signs in and keeps its watch history, spin history and preferences.
- A credential the migration cannot read (see below) is kept, never wiped, and listed under Settings > Integrations for re-entry.
- Old spin history that had no owner on an install that already had an Admin stays unowned; the restore does not reassign it.
- Any Tautulli play stored before it could be verified against your own Plex user id is permanently dropped during the restore, exactly as it would be on an in-place upgrade.
  One you marked watched by hand is kept as your own manual mark.
- The old `docker-compose.yml` defaulted `DECIDARR_ALLOW_PRIVATE_URLS` to `true`.
  v2 defaults it to `false`.
  If your Plex, Tautulli or Overseerr server is on your LAN or the same host, add `DECIDARR_ALLOW_PRIVATE_URLS=true` to the restored `.env` (or the server will stop being reachable after the restore).
  Check the restored `.env` against the current [Environment Variables](../README.md#environment-variables) table for any other new setting (for example `TRUST_PROXY`) your old install never had a chance to set.
  After editing `.env`, run `docker compose up -d` so the change actually takes effect; editing the file alone does not restart the container.

## If the old `.env` is missing something v2 needs

Stored credentials are encrypted using `DECIDARR_SECRET`.
Restoring `.env` keeps that secret so the restored credentials stay readable, which is why the restore replaces the whole file rather than merging values into the fresh one.

`restore.sh` checks this before touching anything, and refuses to continue if the backup's `.env` has no `DECIDARR_SECRET`, or one shorter than 32 characters: the app would otherwise refuse to start after the restore (the same rule a fresh install must meet), only by then the fresh install's data would already be dropped.
Generate one (`openssl rand -hex 32`), add it to the backup's `.env`, and run `restore.sh` again; nothing is changed until that check passes.

What that new secret does to your old credentials depends on whether the old install had ever set `DECIDARR_SECRET` itself:

- **The old install had no `DECIDARR_SECRET` at all** (a pre-v2 install, upgrading for the first time): its stored credentials were never encrypted with it, so a newly generated secret decrypts them exactly as before.
  Nothing is lost; you can use any new secret.
- **The old install already had its own `DECIDARR_SECRET`, and you restore with a different one**: credentials encrypted under that old secret cannot be decrypted with the new one.
  They are kept exactly as stored, never wiped, and listed under Settings > Integrations for re-entry.
  Use the old install's actual `DECIDARR_SECRET` instead (reuse it in the backup's `.env`) if you want them to work without re-entry.
