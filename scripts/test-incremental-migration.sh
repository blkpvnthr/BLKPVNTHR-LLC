#!/usr/bin/env bash
# Incremental migration validation: simulate the hosted upgrade path. Reset to the
# hosted-equivalent baseline (through document_pending_path), seed representative
# "existing" records, then apply the pending migrations and verify data is preserved
# and new objects exist. Local only; never touches hosted. Restores moved files on exit.
set -uo pipefail
DB="${1:-postgresql://postgres:postgres@127.0.0.1:54422/postgres}"
MIG=supabase/migrations
PENDING="20261129140000_funding_workspace 20261129150000_authz_hardening 20261129160000_capital_funding 20261129170000_capital_seed_correction 20261129180000_financial_workspace 20261202120000_records_governance"
TMP="$(mktemp -d)"
restore() { for m in $PENDING; do [ -f "$TMP/${m}.sql" ] && mv -f "$TMP/${m}.sql" "$MIG/"; done; rmdir "$TMP" 2>/dev/null || true; }
trap restore EXIT

echo "→ move pending migrations aside (simulate hosted baseline)"
for m in $PENDING; do mv "$MIG/${m}.sql" "$TMP/"; done
echo "→ reset to hosted-equivalent baseline"
supabase db reset --local >/dev/null 2>&1 || { echo "baseline reset failed"; exit 1; }
echo "→ seed representative existing records"
psql "$DB" -q -c "insert into corporate.governance_records (organization_id,title,record_type) values ('0b1c0000-0000-0000-0000-000000000001','Pre-upgrade charter','articles');" >/dev/null 2>&1
before=$(psql "$DB" -tAc "select count(*) from corporate.governance_records" 2>/dev/null | tr -d ' ')
echo "→ restore + apply pending migrations (incremental upgrade)"
for m in $PENDING; do mv -f "$TMP/${m}.sql" "$MIG/"; done
supabase migration up --local >/dev/null 2>&1 || { echo "incremental apply FAILED"; exit 1; }
after=$(psql "$DB" -tAc "select count(*) from corporate.governance_records" 2>/dev/null | tr -d ' ')
charter=$(psql "$DB" -tAc "select count(*) from corporate.governance_records where title='Pre-upgrade charter'" 2>/dev/null | tr -d ' ')
newtbl=$(psql "$DB" -tAc "select count(*) from information_schema.tables where table_schema='administration' and table_name='legal_holds'" 2>/dev/null | tr -d ' ')
capfn=$(psql "$DB" -tAc "select count(*) from pg_proc where proname='capital_dashboard'" 2>/dev/null | tr -d ' ')

echo "pre-upgrade rows=$before, post-upgrade rows=$after, charter preserved=$charter, legal_holds present=$newtbl, capital_dashboard present=$capfn"
if [ "$before" = "$after" ] && [ "$charter" = "1" ] && [ "$newtbl" = "1" ] && [ "$capfn" = "1" ]; then
  echo "INCREMENTAL MIGRATION OK: existing data preserved + pending objects applied."
else
  echo "INCREMENTAL MIGRATION FAILED."; exit 1
fi
