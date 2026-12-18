# Rolling back a bad change

Use the section for the part that broke. Undo one thing at a time, then check
the app before undoing anything else.

## Website (motamaati.in)

Fastest: in Vercel, open the kharch-baant project, go to Deployments, pick the
last production deployment that worked and choose **Instant Rollback**. No
code changes are needed and it takes effect in seconds.

Then fix the code: every merge to main is preceded by a branch named
`backup/<date>-before-prNN` that points at main as it was. Revert the merge
commit on main (`git revert <sha>`) in a pull request, or reset main to the
backup branch if several merges need undoing.

## Android app

In Google Play Console, open the release and choose **Halt rollout**. Users
who already updated keep the new version; build a fix with a higher version
code. Play doesn't let you push an older version code.

## Edge functions (send-email, suggest-tag, native-bridge)

Merging a change under `supabase/functions/` to main deploys it straight
away through Supabase's GitHub integration. To undo, revert the commit on main
in a pull request; the merge redeploys the previous code. Copies of the
functions before PR 49 are kept outside the repo.

## Database (migrations)

Each migration from 16 December 2026 onwards has an undo script with the same
file name in `supabase/rollbacks/`. It puts the changed functions, policies and
grants back as they were just before the migration was applied. It does not
bring back rows that the migration changed or deleted; each script says so
where that applies.

To undo a migration:

1. Read the undo script. Most of them reopen the gap the migration closed.
2. In the Supabase dashboard for Gandiva, open the SQL editor and run the
   script.
3. Remove the migration's row from `supabase_migrations.schema_migrations`
   so the migration history matches, and revert the migration file in git.

Undo newer migrations before older ones.

If data itself is lost or corrupted, an undo script won't help: restore from a
backup instead (see `docs/ops-backup-pitr.md`). On the free Supabase plan
there are no daily backups kept by Supabase.

## Writing a new migration

Every new file in `supabase/migrations/` needs an undo script with the same
name in `supabase/rollbacks/`, written before the migration is applied. A unit
test fails if one is missing.
