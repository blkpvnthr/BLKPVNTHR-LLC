# BLKPVNTHR Admin — Deployment, Migration & Rollback Plan

**Date:** 2026-11-29 · **RC candidate commit:** `worktree-admin` tip (see §7). **Nothing in this plan has been executed against hosted/production** — it is prepared for explicit owner authorization. No `main` push, no production promotion, no paid infra.

## 1. Shared-infrastructure reality

Preview and production share **one** hosted Supabase project (`gbaepwxbatrctxoyeysm`). Therefore **a hosted migration is a production-affecting operation**, even when triggered for preview. All migrations are developed + validated on **local Supabase**; hosted application is gated on owner authorization.

## 2. Pending hosted migrations (repo ahead of hosted)

Hosted's latest applied migration is `document_pending_path` (version `20261129033558`). The repo contains **three** validated migrations **not yet on hosted**:

| Order | File | Dependencies | Effect |
|---|---|---|---|
| 1 | `20261129140000_funding_workspace.sql` | business/funding domains, `apply_record_table` | F2 workspace tables (sections, revisions, budget, approvals, templates, **immutable snapshots**) |
| 2 | `20261129150000_authz_hardening.sql` | all record tables, `tg_audit_columns`, `tg_membership_guard`, storage policy | F7 column-level grants, attribution/immutability triggers, membership guard, storage-delete separation, audit redaction |
| 3 | `20261129160000_capital_funding.sql` | `apply_record_table` | Capital & Funding 10 entities + synthetic $20k seed |

All replay cleanly in sequence on a fresh local DB (full-chain `supabase db reset` verified). Apply **in timestamp order**.

**UPDATE — pending hosted migrations is now SIX** (hosted still through `document_pending_path`):
1. `20261129140000_funding_workspace` · 2. `20261129150000_authz_hardening` · 3. `20261129160000_capital_funding` · 4. `20261129170000_capital_seed_correction` · 5. `20261129180000_financial_workspace` · 6. `20261202120000_records_governance`.

**Incremental-upgrade validation (data-safe):** `scripts/test-incremental-migration.sh` resets to the hosted baseline, seeds representative existing records, applies all six pending migrations, and verifies existing data is preserved + new objects (legal_holds, capital_dashboard) present — **PASS**. This complements the clean-install replay: the hosted upgrade will not lose corporate records. (The authz_hardening column-grant/trigger changes apply to already-populated tables without data loss; the rest are additive.)

## 3. Production-frontend compatibility with F7 restricted privileges

**Do not assume backward compatibility merely because migrations are additive — analyzed explicitly:**

- Production frontend is `main` @ `ceafcb2` (P2 build: corporate-governance + federal-registrations via the generic gateway).
- The F7 column grants permit `authenticated` to INSERT business columns + `organization_id`, and UPDATE business columns + `status` + `deleted_*`; they **revoke** writing `id`, `created_*`, `updated_*`, `row_version`, and `organization_id`-on-update.
- The `ceafcb2` gateway (`data.js`) inserts `organization_id` + business columns and updates business columns + `status`/`deleted_*`/`deleted_by` only — it **never** writes the revoked columns. → **Compatible.**
- `tg_audit_columns` now forces `created_by/created_at/row_version` server-side; `ceafcb2` never supplied them. → Compatible (and fixes the latent audit bug).
- Storage-delete now needs `documents.delete`; `ceafcb2` has no delete path. Membership guard tightening; `ceafcb2` has no membership UI. Audit redaction; `ceafcb2` has no audit viewer. → All compatible.
- **Conclusion:** applying `authz_hardening` to hosted is backward-compatible with the current production frontend. `funding_workspace` + `capital_funding` are purely additive (new tables); existing features unaffected.

## 4. Backup procedures (owner, before applying)

- **Database:** `pg_dump` (or Supabase dashboard backup) of `gbaepwxbatrctxoyeysm` — Free plan has **no PITR**, so a manual dump is mandatory. Store off-platform.
- **Storage:** export the private `documents` bucket out-of-band (Supabase dashboard / Storage API) — not covered by DB dumps.
- **Firewall:** `GET /v1/security/firewall/config` → archive JSON (currently *no custom config*, so baseline = default).

## 5. Preflight checks

- Confirm hosted schema_migrations latest = `document_pending_path`.
- Confirm backups captured (DB + Storage).
- Re-run `scripts/run-db-tests.sh` + `supabase db reset` locally on the exact RC commit.
- Review Supabase security advisors (expect only the known by-design WARNs).

## 6. Execution sequence (owner-authorized)

1. Take backups (§4).
2. Apply the 3 pending migrations in order (via `supabase db push` or MCP `apply_migration`), low-traffic window.
3. Post-migration checks (§8).
4. (Separately) promote the frontend only after explicit cutover approval — `git push origin worktree-admin:main` (fast-forward; triggers production build). **Still unauthorized.**

## 7. Release candidate

Tag `admin-v1.0-rc1` is created **only after** the remaining independently-executable milestones (F4 calendar/notifications, F5 integrations, full F6 browser tests) land — it is **not** cut yet to avoid a premature RC. The current validated tip is recorded in `git log` on `worktree-admin`.

## 8. Post-migration checks (hosted, after apply)

- `supabase_migrations.schema_migrations` shows all 3 new versions.
- Run the negative suite against hosted with a **synthetic test org** (not real corporate records): attribution forgery, org reassignment, final-owner, version immutability, storage-delete separation.
- Smoke: existing record CRUD + Document Vault upload/download + an export in each format.
- Advisors clean (only known by-design WARNs).

## 9. Rollback — each layer is independent

- **Frontend:** Vercel → promote the previous production deployment (one click). Does **not** revert DB or firewall.
- **Database:** migrations are additive/privilege-tightening. To revert privilege changes, apply compensating migrations (re-grant, restore prior trigger bodies — kept in git history). Data loss → restore from the `pg_dump`/backup. A Vercel rollback does **not** touch the DB.
- **Storage:** restore objects from the bucket backup; a Vercel/DB rollback does not restore Storage.
- **Firewall:** re-`PUT` the archived prior config (baseline = no custom config / default).

## 10. Owner actions required

1. Authorize + apply the 3 pending hosted migrations (after backups).
2. Apply the Vercel WAF (`docs/admin/vercel-firewall.md`; connector 403 → owner-run CLI).
3. Enable required-status-check branch protection on the production branch using the **Admin CI** workflow (repo-admin action — cannot be set without admin permissions).
4. Approve the production cutover (fast-forward `main`).
5. Provide the 7 microloan-intermediary identities + any integration credentials (F5).
