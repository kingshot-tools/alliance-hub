#!/bin/sh
# Usage: PGHOST=... PGPORT=... PGUSER=... ./run_tests.sh   (needs a scratch Postgres. Never run this on Supabase.)
set -e
DB=hub_test
dropdb --if-exists $DB; createdb -E UTF8 -T template0 --locale=C.UTF-8 $DB
here=$(dirname "$0")
psql -d $DB -q -v ON_ERROR_STOP=1 -f "$here/supabase_stub.sql"
for f in "$here"/../migrations/*.sql; do psql -d $DB -q -v ON_ERROR_STOP=1 -f "$f"; done
psql -d $DB -q -v ON_ERROR_STOP=1 -f "$here/rules_test.sql"
psql -d $DB -q -v ON_ERROR_STOP=1 -f "$here/register_test.sql"
psql -d $DB -q -v ON_ERROR_STOP=1 -f "$here/servers_test.sql"
psql -d $DB -q -v ON_ERROR_STOP=1 -f "$here/plan_test.sql"
psql -d $DB -q -v ON_ERROR_STOP=1 -f "$here/sw_test.sql"
psql -d $DB -q -v ON_ERROR_STOP=1 -f "$here/buffs_test.sql" > /dev/null
psql -d $DB -q -v ON_ERROR_STOP=1 -f "$here/leaders_test.sql" > /dev/null
psql -d $DB -q -v ON_ERROR_STOP=1 -f "$here/schedule_test.sql" > /dev/null
psql -d $DB -q -v ON_ERROR_STOP=1 -f "$here/players_test.sql" > /dev/null
psql -d $DB -q -v ON_ERROR_STOP=1 -f "$here/kvk_test.sql" > /dev/null
psql -d $DB -q -v ON_ERROR_STOP=1 -f "$here/crests_test.sql" > /dev/null
psql -d $DB -q -v ON_ERROR_STOP=1 -f "$here/kvmap_test.sql" > /dev/null
psql -d $DB -q -t -f "$here/report.sql" | grep -v '^$'
