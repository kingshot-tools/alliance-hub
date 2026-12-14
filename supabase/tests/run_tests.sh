#!/bin/sh
# Usage: ./run_tests.sh   (needs a scratch Postgres reachable with PGHOST/PGPORT/PGUSER set; never run this on Supabase)
set -e
DB=hub_test
dropdb --if-exists $DB; createdb $DB
here=$(dirname "$0")
psql -d $DB -q -v ON_ERROR_STOP=1 -f "$here/supabase_stub.sql"
for f in "$here"/../migrations/*.sql; do psql -d $DB -q -v ON_ERROR_STOP=1 -f "$f"; done
psql -d $DB -q -t -f "$here/rules_test.sql" | grep -v '^$'
