#!/usr/bin/env bash
# Run version-controlled database authorization / integrity tests against a LOCAL
# Supabase database. Each test is self-contained and rolls itself back (it ends with
# `raise exception` carrying PASS/FAIL lines). Exits non-zero if any test reports FAIL
# or produces no results (i.e. errored before asserting). Never targets hosted.
set -uo pipefail
DB="${1:-postgresql://postgres:postgres@127.0.0.1:54422/postgres}"
TESTS=(
  supabase/tests/authz_test.sql
  supabase/tests/capital_invariants_test.sql
  supabase/tests/retention_test.sql
)
fail=0
for t in "${TESTS[@]}"; do
  echo "── $t ──"
  out="$(psql "$DB" -f "$t" 2>&1)"
  echo "$out" | grep -E ': (PASS|FAIL)$' || true
  if echo "$out" | grep -q ': FAIL$'; then echo "  ✗ FAILED: $t"; fail=1; fi
  if ! echo "$out" | grep -q ': PASS$'; then echo "  ✗ NO RESULTS (test errored):"; echo "$out" | tail -6; fail=1; fi
done
if [ "$fail" -eq 0 ]; then echo "All DB tests passed."; else echo "DB tests FAILED."; fi
exit $fail
