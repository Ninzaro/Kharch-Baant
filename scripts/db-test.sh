#!/usr/bin/env bash
# Builds a throwaway local Postgres from the live schema snapshot, applies any
# migrations newer than the snapshot, then runs every supabase/tests/*.test.sql.
# Needs psql and a Postgres server reachable through PG* env vars (CI uses a service container).
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${TEST_DB:-kb_test}"
SNAPSHOT_STAMP=20261214000000
psql -v ON_ERROR_STOP=1 -q -d postgres -c "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
run() { psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$1"; }
psql -q -d postgres -c "ALTER DATABASE $DB SET search_path = public, extensions"
run supabase/tests/prelude.sql
PGOPTIONS='-c search_path=public,extensions -c check_function_bodies=off' psql -v ON_ERROR_STOP=1 -q -d "$DB" -f supabase/tests/live-schema.sql
export PGOPTIONS='-c client_min_messages=warning'
for m in supabase/migrations/*.sql; do
  stamp=$(basename "$m" | cut -c1-14)
  if [[ "$stamp" > "$SNAPSHOT_STAMP" ]]; then echo "migration $(basename "$m")"; run "$m"; fi
done
shopt -s nullglob
run supabase/tests/helpers.sql
status=0
tmp=$(mktemp)
for t in supabase/tests/*.test.sql; do
  echo "test $(basename "$t")"
  if ! psql -v ON_ERROR_STOP=1 -q -d "$DB" -c "SET client_min_messages = notice" -f "$t" >/dev/null 2>"$tmp"; then status=1; fi
  sed -e 's/^psql:[^ ]* //' -e 's/^NOTICE:  //' "$tmp"
done
exit $status
