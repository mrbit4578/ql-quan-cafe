#!/bin/sh
# Target must already provide auth.uid(), authenticated and anon (fresh Supabase or test PG).
set -eu
root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
dir=$(dirname "$1")
file=$(basename "$1")
cd "$dir"
sha256sum -c "$file.sha256"
test "$(psql -XAt -v ON_ERROR_STOP=1 -c "select (to_regnamespace('cafe') is null and to_regprocedure('public.cafe_rpc(text,jsonb)') is null)::int")" = 1 ||
  { echo 'Target already has cafe data or RPC. Aborted.' >&2; exit 1; }
pg_restore -d "${PGDATABASE:?Choose a new PGDATABASE}" --no-owner --exit-on-error --single-transaction "$file"
psql -X -v ON_ERROR_STOP=1 -f "$root/sql/003_api.sql"
psql -X -v ON_ERROR_STOP=1 -c "select (select count(*) from cafe.menu_items) as menu,(select count(*) from cafe.tables) as tables,(select count(*) from cafe.orders) as orders,(select coalesce(sum(amount),0) from cafe.payments) as net,(select count(*) from cafe.audit_log) as audit;"
