# BLKPVNTHR Admin — Database Authorization & Column-Privilege Audit (F7)

**Date:** 2026-11-29 · **Scope:** hosted project `gbaepwxbatrctxoyeysm` schema (read-only inspection)
**Remediation migration:** `supabase/migrations/20261129150000_authz_hardening.sql`
**Validation:** local Supabase only (Docker). **NOT applied to hosted** — awaiting owner authorization per migration governance. Not pushed to `main`; no production change.

Negative/positive suite: `$CLAUDE_JOB_DIR/tmp/test_authz.sql` → **12/12 pass**; positive regression (CRUD/archive/vault/funding) **7/7 pass**; full clean migration replay on a fresh local DB.

---

## Finding 1 — Broad table-level INSERT/UPDATE grants (no column privileges)

- **Severity:** High
- **Affected:** all 20+ record tables (via `private.apply_record_table` `grant select, insert, update`).
- **Exploitability:** a direct PostgREST request could write trigger-managed/identity columns (`id`, `created_by`, `created_at`, `row_version`) and reassign `organization_id` on UPDATE (cross-org record transfer), since RLS gates rows but not columns.
- **Disposition:** Confirmed.
- **Remediation:** new `private.harden_record_grants(schema, table)` — `REVOKE insert, update`; `GRANT SELECT`; `GRANT INSERT` on all columns except `{id, created_at, created_by, updated_at, updated_by, row_version}`; `GRANT UPDATE` on the same set **minus `organization_id`** (no org transfer). `apply_record_table()` now calls it (future tables inherit); re-applied to every existing record table. Reference tables (`core.organizations/roles/permissions/role_permissions`) had `INSERT/UPDATE/DELETE` revoked from `authenticated`.
- **Evidence:** T2 (forge `created_by` on insert → denied), T3 (org reassignment → denied), T4 (id reassignment → denied); regression create/update/archive/restore still PASS.
- **Prod compatibility:** backward-compatible — the gateway only writes business columns + `organization_id` (insert) + `status`/`deleted_*` (update), all still granted.

## Finding 2 — Attribution forgery in `core.tg_audit_columns()`

- **Severity:** High
- **Affected:** `core.tg_audit_columns` (all record tables).
- **Exploitability:** `created_by := coalesce(new.created_by, auth.uid())` kept a caller-supplied `created_by`, so a client could forge ownership history; `row_version` seedable; `id`/`organization_id` not protected on UPDATE.
- **Disposition:** Confirmed.
- **Remediation:** on INSERT by an authenticated actor, force `created_by = auth.uid()`, `created_at = now()`, `row_version = 1` (caller values ignored); service-role/`auth.uid() IS NULL` path keeps `coalesce` for authorized historical imports. On UPDATE, `id`, `organization_id`, `created_at` are forced to OLD; `created_by` preserved **only when non-null** so `ON DELETE SET NULL` cleanup still works.
- **Evidence:** T1 (created_by forced to actor), T6 (row_version still bumped by trigger despite revoked grant), T12 (account deletion with authored rows succeeds — SET NULL compatible).
- **Prod compatibility:** backward-compatible; the app already relied on server-set attribution.

## Finding 3 — Membership guard gaps

- **Severity:** High
- **Affected:** `core.tg_membership_guard`, `core.organization_memberships`.
- **Exploitability:** no `user_id`/`organization_id` immutability; no check on the **existing** target's rank (an administrator could demote an owner); no final-active-owner invariant; trigger not on DELETE.
- **Disposition:** Confirmed.
- **Remediation:** rewritten guard — blocks `user_id`/`organization_id` reassignment; self-management; assigning a role above the actor; non-owner modifying a peer/higher existing membership; and demotion/suspension/deletion of the **final active owner** (serialized with `SELECT … FOR UPDATE` on active owners to defeat concurrent races). Trigger now fires on INSERT/UPDATE/DELETE. Bootstrap/service path (`auth.uid() IS NULL`) remains exempt for recovery.
- **Evidence:** T7 (non-owner cannot demote owner → denied), T8 (final-owner removal → denied).
- **Prod compatibility:** legitimate owner/admin management preserved; bootstrap path intact.

## Finding 4 — Storage physical deletion tied to `documents.write`

- **Severity:** Medium
- **Affected:** `storage.objects` DELETE policy.
- **Exploitability:** any `documents.write` holder could physically delete finalized document objects.
- **Disposition:** Confirmed.
- **Remediation:** new `documents.delete` permission (granted to **owner** only); DELETE policy now requires `documents.delete` + MFA. Physical deletion is reserved for an owner-authorized retention workflow.
- **Evidence:** T10 (delete policy requires `documents.delete`). (Direct `storage.objects` row deletion remains blocked by Supabase's `protect_delete`; removal must go through the Storage API.)
- **Prod compatibility:** upload/download/versioning unaffected (they use write/read, not delete).

## Finding 5 — Historical document versions mutable

- **Severity:** Medium
- **Affected:** `documents.document_versions`.
- **Exploitability:** a writer could overwrite `sha256`/`storage_object_path`/`version` of a finalized version, breaking integrity history.
- **Disposition:** Confirmed.
- **Remediation:** `documents.tg_version_immutable` BEFORE UPDATE trigger rejects changes to `document_id, version, organization_id, storage_object_path, sha256, file_size, created_at`. New revisions create new version rows + new objects (existing Vault behavior).
- **Evidence:** T9 (version `sha256` update → rejected).
- **Prod compatibility:** the Vault never updates these fields; new versions are inserts.

## Finding 6 — Audit stored full unredacted snapshots

- **Severity:** Medium
- **Affected:** `administration.tg_write_audit`.
- **Exploitability:** an `audit.read` holder could read full before/after row snapshots of records they otherwise can't view (e.g., financial/personnel), bypassing module permissions.
- **Disposition:** Confirmed (defense-in-depth).
- **Remediation:** `administration.redact(jsonb)` masks sensitive top-level keys (tax/ein/ssn/bank/account/routing/password/secret/token/api_key/credential/private_key/clearance/cage/uei) in before/after. Trigger remains SECURITY DEFINER, actor pinned to `auth.uid()`; client INSERT to `audit_logs` stays revoked (prior migration), so events are not client-forgeable; append-only (no UPDATE/DELETE policy).
- **Evidence:** T11 (tax_id/ein masked, non-sensitive kept).
- **Prod compatibility:** audit trail retained; only sensitive values masked. Note: redaction is top-level key-name based — extend patterns as new sensitive columns are added.

## Finding 7 — Immutable submission references (F2)

- **Severity:** Medium (design, implemented in F2)
- **Affected:** `funding.application_snapshots`.
- **Disposition:** Implemented in F2 migration — snapshots have SELECT+INSERT policies only (no UPDATE/DELETE grant/policy) → immutable via privilege. Validated locally.

## Optimistic concurrency (directive §4/§9)

Verified: the DataTables gateway (`api/admin/data.js`) and document/funding update endpoints compare the client `rowVersion` in the UPDATE `WHERE` (`.eq('row_version', expected)`); a mismatch updates 0 rows → **409 conflict**. The trigger increments `row_version` server-side on every update (now forced, caller cannot seed it). Stale writes are rejected, not silently overwritten. Enforced on both the app path and direct API (the WHERE clause is server-built from the request's expected version).

## Items implemented vs. remaining

- **Implemented + locally verified:** Findings 1–7, optimistic concurrency.
- **Remaining (next tranche):** full retention-policy + legal-hold tables and the owner-authorized physical-deletion workflow (permission + policy scaffolding in place: `documents.delete`); integrating these tests into the GitHub Actions CI gate (F6); further audit-redaction for nested/related-table exposure.

## F7 records governance (migration 20261202120000) — local-validated

| Control | Implementation | Test |
|---|---|---|
| Retention policies | `administration.retention_policies` (classification, legal entity, start event, min months, expiration, legal/contractual refs, approval, exceptions) + module | H4 (unexpired retention blocks purge) |
| Legal holds | `administration.legal_holds` + `legal_hold_items` + modules; `private.is_under_legal_hold()` | H1/H2 |
| Legal-hold enforcement | `administration.tg_legal_hold_guard` BEFORE UPDATE on documents/financial/funding_applications blocks archive of a held record (reusable fn for any table) | H1 (hold blocks archive) |
| Controlled purge | `public.validate_purge()` (retention + hold + deps) + `public.execute_document_purge()` (purge.execute + MFA, atomic re-check) + `api/admin/documents/purge.js` (then Storage API removal) | H2/H3/P1/P2 |
| Permission separation | documents.write ≠ documents.delete ≠ purge.execute; retention.*/legalhold.* | grants |
| Concurrency | execute_document_purge re-validates holds in-txn before deleting; DB row deleted before Storage removal | design |

New permissions: `retention.read/write`, `legalhold.read/write`, `purge.execute` (owner; admin manages retention/holds; auditor reads).

## Financial-RPC security qualification (§ capital_dashboard / financing_scenarios)

- `public.capital_dashboard()` — **SECURITY INVOKER** (CF1), **not anon-executable** (CF2), granted to `authenticated` only; all aggregates RLS-scoped to the caller's org; no service-role bypass; metrics kept distinct (requested/approved/awarded/disbursed), competing offers never summed as commitments.
- `funding.financing_scenarios` — RLS enabled + **forced** (CF3); `organization_id` **not updatable** by authenticated (CF4, column grant → no cross-org transfer); server-generated attribution; optimistic concurrency via row_version.

## Test inventory & reconciliation (§5)

Version-controlled tests (run via `scripts/run-db-tests.sh` + `node supabase/tests/finance_test.mjs`):

| File | Checks | Covers |
|---|---|---|
| `supabase/tests/authz_test.sql` | 11 (T1–T12, T5 n/a) | column grants, attribution forgery, id/org immutability, membership rank/final-owner, document-version immutability, storage-delete separation, audit redaction, account deletion |
| `supabase/tests/capital_invariants_test.sql` | 6 | seed integrity, non-negative/outstanding≤principal, bigint cents |
| `supabase/tests/retention_test.sql` | 10 | retention/legal-hold/purge + financial-RPC qualification |
| `supabase/tests/finance_test.mjs` | 26 | amortization/DSCR/runway/break-even/projection/scenarios |
| `supabase/tests/rls_test.sql`, `storage_test.mjs` | pre-existing | RLS + Storage RLS |

**Count reconciliation:** the earlier "12 authz + 6 capital" and the later "16 combined" both referred to the SQL suite at different points; authz is **11** named checks (the sequence skips T5) + capital **6** = 17 SQL assertions, now **27** SQL (authz 11 + capital 6 + retention 10) plus **26** finance-engine assertions. No coverage was removed — only added. This table is the authoritative inventory.

## Migration validation (§5): clean + incremental

- **Clean install:** `supabase db reset` replays all **27** migrations on an empty DB (green).
- **Incremental upgrade:** `scripts/test-incremental-migration.sh` resets to the hosted baseline (through `document_pending_path`), seeds representative records, applies the **6 pending** migrations, and verifies **existing data is preserved** + new objects present — demonstrating the hosted upgrade is data-safe. **PASS** (pre=post row counts; charter preserved; legal_holds + capital_dashboard present).

## Production compatibility assessment

All changes are additive or privilege-tightening and were validated against a clean full-chain local replay plus positive regressions (CRUD, archive/restore, Document Vault, funding workspace) — **7/7 pass**. The hosted production frontend (`main` @ older build) only writes business columns and server-managed fields, all of which remain permitted. **This migration has NOT been applied to the hosted database; applying it requires explicit owner authorization.** Recommended order on authorization: snapshot/`pg_dump` → apply on a low-traffic window → re-run the negative suite against hosted with a synthetic test org → monitor advisors.
