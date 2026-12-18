# Nightly database backup and restore

Every night at 2:00 AM India time, the **Nightly database backup** workflow
copies the live Kharch-Baant database (schemas `public`, `app_private` and
`supabase_migrations`), encrypts it with your passphrase and keeps it for 30
days as a workflow artifact. The repository is public, so only the encrypted
file is ever stored.

Not included: Clerk sign-in data (it lives in Clerk) and files in Supabase
Storage (only their database rows are copied).

## One-time setup

1. In Supabase, open the Gandiva project, press **Connect**, and copy the
   **Session pooler** connection string (the direct one doesn't work from
   GitHub). Put the database password in place of `[YOUR-PASSWORD]`.
2. In GitHub, open the repository's **Settings > Secrets and variables >
   Actions** and add:
   - `SUPABASE_DB_URL`: the connection string from step 1.
   - `BACKUP_PASSPHRASE`: a long passphrase (16+ characters). Keep it in a
     password manager. Without it the backups can't be opened.
3. Open **Actions > Nightly database backup > Run workflow** once, and check
   it turns green.

## Restore

1. Open **Actions > Nightly database backup**, pick the run you want, and
   download its artifact. Unzip it to get `kharch-baant-<time>.dump.gpg`.
2. Decrypt it (asks for the passphrase):

   ```bash
   gpg --output kharch-baant.dump --decrypt kharch-baant-<time>.dump.gpg
   ```

3. Look before restoring anything live:

   ```bash
   pg_restore --list kharch-baant.dump | head -50
   ```

4. Restore. Safest is into a new, empty Supabase project first, then check
   the data:

   ```bash
   pg_restore --no-owner --no-privileges --clean --if-exists \
     --dbname "<connection string of the target database>" kharch-baant.dump
   ```

   `--clean` drops and recreates the copied tables in the target, so point it
   at the live database only when you mean to roll it back to the backup.

Use the Postgres 17 tools (`pg_restore --version` should say 17).
