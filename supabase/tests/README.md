# Database tests

`scripts/db-test.sh` builds a throwaway Postgres database and checks the join
rules in the `*.test.sql` files against it.

1. `prelude.sql` adds the few pieces Supabase normally provides (roles, the
   `auth` schema, extensions).
2. `live-schema.sql` is the live Gandiva schema as of 14 Dec 2026: tables,
   policies, functions and grants, with no data.
3. Every migration in `supabase/migrations/` newer than that snapshot is applied.
4. `helpers.sql` adds `tests.login(sub, email)` to act as a signed-in user and
   `tests.check(condition, what)`.
5. Each `*.test.sql` file runs in its own transaction and rolls back.

Run it locally with a Postgres 16 server reachable through the usual `PG*`
environment variables:

```
PGHOST=localhost PGUSER=postgres ./scripts/db-test.sh
```

CI runs the same script in `.github/workflows/db-tests.yml`.

After a migration is applied to Gandiva, regenerate `live-schema.sql` from the
live database and move `SNAPSHOT_STAMP` in the script forward, so the snapshot
and the migrations don't overlap.
