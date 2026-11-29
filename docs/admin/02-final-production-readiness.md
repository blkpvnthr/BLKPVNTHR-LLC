# BLKPVNTHR Administrative Portal — Final Production Readiness Report

**Date:** 2026-11-29
**Branch:** `worktree-admin` (preview) — **NOT promoted to production**
**Release candidate:** `680e633` (preview `blkpvnthr-9qvhkan4q-panther-byte.vercel.app`)
**Supabase project:** `gbaepwxbatrctxoyeysm` (shared by preview and production — see §9)
**Prepared by:** autonomous implementation + a 10-agent read-only audit (`wf_2ab1bbc2-29e`)

> **Production promotion remains prohibited** until the owner explicitly approves. This
> report is evidence-based: each claim cites code, a migration, a test run, or a live query.
> Where something is incomplete it is marked so — completion is **not** reported as near-done.

---

## 1. Executive summary

The portal's **security substrate (P1–P2) is sound and live-verified**: RLS is enabled and
FORCED on all 25 record/core tables with `has_permission + is_mfa` on every policy, there is
no `service_role` bypass in the app, no privileged secret exists in the git object database,
and the public marketing site is byte-for-byte unchanged.

This iteration (a) ran a comprehensive read-only audit that surfaced **0 critical / 9 high /
8 medium / 6 low** findings, (b) **remediated the two high infrastructure defects and the
medium audit-integrity / rate-limit issues**, and (c) **implemented five previously-missing
modules** (Dashboard, Audit Logs viewer, Tasks, Grant Readiness Center, Settings) plus a real
**XLSX/DOCX export framework** — all verified end-to-end on preview (**18/18** final checks,
**21/21** scope/CRUD checks, **10/10** gateway matrix checks).

**Still not implemented** (honestly deferred): the full Document Vault application (upload/
download/versioning/preview/ZIP/SHA-256 UI — only the DB+Storage substrate exists), the
advanced Funding workflow (proposal editor, immutable snapshots, package generation,
post-award), external integrations (Google Workspace, GitHub, DocuSign, Resend), PDF and
Google export formats, Calendar/Notifications, and an automated CI test gate. The record
tables ship **empty** (no seeded owner data).

**Verdict: not production-ready as the full advertised spec.** The implemented core
(auth/MFA/RLS, 16 record modules + audit viewer, dashboard, readiness baseline, settings,
CSV/XLSX/DOCX export) is suitable for controlled internal use after the owner completes the
remaining actions in §12.

---

## 2. Module inventory

| Module | Status | Evidence |
|---|---|---|
| Authentication (login/session/logout, AAL2 gate) | implemented-tested | `middleware.js`, `api/admin/auth/*`; 18/18 + prior 19/19 flows |
| MFA (TOTP enroll/verify, mandatory AAL2) | implemented-tested | `api/admin/auth/mfa/*`, `private.is_mfa()` in every RLS policy |
| Dashboard (DB-driven metrics) | implemented-tested | `admin_dashboard()` RPC + `api/admin/dashboard.js` + `dashboard.js`; test "dashboard endpoint" |
| 14 record modules (corporate/finance/IP/personnel/research/commercialization/funding) | implemented-tested | `api/admin/data.js`, `resources.js`; 21/21 + 10/10 matrix |
| Tasks | implemented-tested | `administration.tasks` + module; test "task create/update/archive" |
| Audit Logs viewer (read-only, append-only) | implemented-tested | gateway `readonly`/`appendOnly`; test "audit viewer lists rows" + "write blocked 403" |
| Grant Readiness Center (baseline + configurable requirements) | implemented-tested | `grant_readiness()` RPC + `readiness_requirements` + page; test "readiness assessment" |
| Settings (profile/password/MFA/security/org/users-roles) | implemented-tested | `settings.html`, `api/admin/{profile,members}.js`; test "profile update"/"members list" |
| Export framework (CSV/XLSX/DOCX) | implemented-tested | `exporters.js`, `zip.js`, `export.js`; test "export XLSX/DOCX valid zip" |
| Document Vault (full application) | **not-implemented** | only `documents.*` tables + private Storage bucket exist; no upload/download/version/ZIP/hash UI or API |
| Funding advanced workflow (proposal editor/snapshots/packages/post-award) | **not-implemented** | flat CRUD only; no proposal/snapshot/package tables |
| Export: PDF, Google Docs/Sheets | **not-implemented** | 400 for `pdf`; Google gated on unbuilt OAuth |
| Export governance (export_history, signed URLs, retention) | **not-implemented** | no `export_history` table; file streamed inline |
| Integrations (Google/GitHub/DocuSign/Resend) | **not-implemented** | no OAuth/connector code; Resend provisioned externally but unused |
| Calendar / Notifications | **not-implemented** (deferred) | nav shows coming-soon; no table/API |

---

## 3. Database schema inventory

Schemas (API-exposed): `public, corporate, finance, research, commercialization, funding,
documents, administration` (+ `core`, `private` not exposed).

Record tables (all RLS enabled + FORCED, S/I/U policies gated on `has_permission + is_mfa`,
no DELETE policy, audit + concurrency + indexes via `private.apply_record_table`):

- `corporate`: governance_records, ownership_records, legal_records, federal_registrations, compliance_obligations, **ip_assets**
- `finance`: financial_records
- `research`: personnel, programs *(shared by STRIX/C-Engine/AFIIS/ATLAS via `scope`)*
- `commercialization`: commercialization_records
- `funding`: funding_opportunities, funding_applications, awards
- `administration`: tasks, readiness_requirements, audit_logs *(append-only)*, rate_limits *(deny-all)*
- `documents`: folders, documents, document_versions, document_links *(substrate; no app yet)*

RPCs: `me`, `admin_dashboard`, `grant_readiness(text)`, `list_members`, `update_my_profile`,
`log_export`, `rl_hit`, `bootstrap_owner` (service-role), `rls_auto_enable` (event trigger).

## 4. Migration history (chronological)

```
core_foundation → lockdown_rls_auto_enable (now idempotent) → identity_rpc →
bootstrap_owner_rpc → rate_limit → storage_documents → p2_framework →
documents_domain → corporate_domain → lockdown_audit_trigger_rpc →
business_domains → fix_audit_trigger_entity_id →
attribution_fks_on_delete_set_null → audit_log_hardening → rate_limit_hardening →
tasks_domain → dashboard_rpc → readiness → settings_rpcs
```

Clean-replay: the historical blocker (REVOKE on an out-of-band function) is fixed —
`lockdown_rls_auto_enable` now creates the function + event trigger idempotently before the
revoke. A fresh `supabase db reset` / branch / preview can now provision from migrations.
*(A CI `db reset` smoke test is still recommended — see §12.)*

---

## 5. RLS coverage

Live-verified (audit + runtime simulation): **25/25** record/core tables `relrowsecurity` +
`relforcerowsecurity`; every record table has exactly `*_sel/_ins/_upd` policies gated on
`private.has_permission(organization_id, <perm>) AND private.is_mfa()`; **no** DELETE policy or
grant; **no** anon reachability; the gateway uses the publishable key with the caller's JWT
(no `service_role` in `api/` or `src/`). `audit_logs` is now SELECT-only to clients
(INSERT revoked; `is_mfa` added to `audit_select`).

Negative paths proven via rolled-back RLS simulation:
- `aal1` insert → **denied** (MFA gate)
- non-member insert → **denied**; non-member SELECT → **0 rows** (permission gate)

## 6. CRUD test matrix (preview, RLS-scoped)

| Check | Result |
|---|---|
| Create / Retrieve / Update | ✅ all 16 record tables (21/21 + 18/18) |
| Numeric & date persistence | ✅ `amount=1234.56` round-trips; dates stored |
| Optimistic concurrency (row_version → 409) | ✅ "stale update → 409" |
| Search / Filter / Sort / Pagination | ✅ 10/10 gateway matrix |
| Soft delete / Restore | ✅ archive hidden, toggle shows, restore |
| Audit event creation | ✅ 4 events/table (create/update/archive/restore), live-verified on **every** table |
| Cross-scope isolation (research initiatives) | ✅ STRIX/C-Engine cannot see or edit each other; cross-scope update → 409 |
| Unauthorized access rejection | ✅ 401 no-session, 403 read-only, RLS denials |
| Document attachment | ⚠️ `document_id` FK exists; no attachment UI (Document Vault pending) |

Search-injection probe: malicious `q` is neutralized (200, scope preserved) — see `test_matrix.mjs`.

## 7. Export test matrix

| Format | Status | Evidence |
|---|---|---|
| CSV | ✅ formula-injection guard + BOM | test "export CSV" |
| XLSX | ✅ valid OOXML zip, numeric money cells | test "export XLSX valid zip" |
| DOCX | ✅ valid OOXML zip, bordered table | test "export DOCX valid zip" |
| PDF / Google Docs / Google Sheets | ❌ not implemented (400 / OAuth) | test "unsupported format rejected" |
| Scopes: filtered, all, search | ✅ | gateway params |
| Scopes: selected columns (`cols`), ids, date-range (`range_col/from/to`) | ✅ backend; ⚠️ limited UI (format picker only) | `export.js` |
| Scope: current-page | ❌ not wired | — |
| Financial precision | ✅ money fixed to 2dp + numeric XLSX cells | `cell()` in `export.js` |
| Truncation signal | ✅ `X-Export-Truncated` header at 5000 rows | `export.js` |
| `exports.run` enforcement | ✅ 403 without the permission | `export.js` via `me()` |
| Audit of export | ✅ via definer `log_export` RPC (client INSERT revoked) | `audit_log_hardening` |
| export_history / signed URLs / retention | ❌ not implemented | — |

## 8. Document Vault validation

**Substrate only.** `documents.{folders,documents,document_versions,document_links}` exist with
RLS + audit; a private Storage bucket with deny-by-default RLS exists and was tested
(`storage_test.mjs` 10/10). **Not built:** the ten-directory hierarchy seed, upload/download
(signed URL), versioning, preview, cross-module linking UI, classification, ZIP packaging, and
SHA-256 integrity computation. DML + audit on the four tables is verified, but there is no
Vault application. **Classification: not-implemented.**

---

## 9. Infrastructure isolation

**Preview and production share ONE Supabase project (`gbaepwxbatrctxoyeysm`).** Frontend
deployment is isolated (Vercel preview URL vs `blkpvnthr.com`), but the **database is not** —
every migration in §4 has already been applied to the production database. Backward
compatibility: all changes are additive or hardening (new tables, `SET NULL` FKs, policy
tightening, new RPCs); no destructive change to existing columns/data. No test records or QA
accounts remain (verified: `leftover_qa = 0`, all record tables empty). **Do not assume
production DB is untouched because the production git branch is unchanged — it is not.**
Recommended before heavy use: a dedicated staging Supabase project (or Supabase branch) so
schema changes are validated off production. Database and firewall changes are **not** reverted
by a Vercel rollback (see §11).

## 10. Security findings & remediation (from the audit)

**Fixed this iteration:**
- **H** Clean-replay abort → `rls_auto_enable` created idempotently before revoke. ✅
- **H** User deletion/GDPR blocked → all attribution FKs `ON DELETE SET NULL` (live-verified: a user with authored rows can now be deleted). ✅
- **M** Audit-log forgery → client INSERT revoked, `audit_insert` dropped, `is_mfa` added to `audit_select`, app events via `log_export` definer RPC. ✅
- **M** `rl_hit` poisoning/self-neuter → server-fixed limits by bucket prefix, caller limit/window ignored, row cap. ✅ (residual: cross-victim IP throttling — primary control is the edge WAF.)
- **M** No rate limit on data/export → added `rl_hit` guards. ✅
- **M** Firewall export path mismatch (`/exports` → `/export`). ✅
- **L** CSRF empty-secret fail-open → fails closed. ✅
- **M** Financial precision loss in export → money fixed to 2dp + numeric cells. ✅
- **M** Silent 5000-row export truncation → `X-Export-Truncated` header. ✅

**Accepted / deferred (documented):**
- **L** HSTS lacks `includeSubDomains`/`preload` — deliberately left for owner sign-off (cross-subdomain effect on other codebases). 
- **L** Leaked-password protection disabled — Supabase dashboard/Pro toggle (owner).
- **L** Export is a GET with an audit side-effect (SameSite=lax) — low impact (pollution only); recommend SameSite=strict.
- **L** Catalog tables world-readable to authenticated; **L** `core.organizations` dead INSERT grant — low; documented.
- **L** Research initiatives share one permission set (scope is a UI/API partition, not a confidentiality boundary) — documented; add per-initiative perms if siloing is required.
- **M** Export governance (history/signed-URL/retention) — not implemented.

**Confirmed positives:** record-table RLS complete & forced; all DB functions resolve every
referenced column (entity_id fix verified); no privileged secret in git tree or history (only a
client-safe publishable key in a test file + a local-only filter-branch backup ref —
remove with `git update-ref -d refs/original/... && git reflog expire --all && git gc`).

## 11. Deployment & rollback plan

**Release candidate:** `680e633` on `worktree-admin`. Promotion = fast-forward `main`
(ancestor-verified) → Vercel builds production from the same commit → binds `blkpvnthr.com`.
**Blocked pending owner approval.**

Pre-promotion checklist: ✅ RC commit identified · ✅ branch ancestry (main → worktree-admin FF)
· ✅ migration ordering + clean-replay · ✅ marketing regression (none) · ✅ production build
(13 pages) · ⬜ Supabase backup/PITR (Free plan has none — take a manual `pg_dump` or upgrade)
· ⬜ Storage backup · ⬜ firewall config backup (see below) · ⬜ owner password replaced · ⬜
physical mobile test · ⬜ WAF applied.

Rollback (each layer is independent — a Vercel rollback does NOT undo the others):
- **Frontend:** Vercel → promote previous production deployment (one click).
- **Database:** migrations are additive/hardening; to revert, apply compensating migrations
  (e.g. re-add `audit_insert`, revert FKs). The `SET NULL` FKs and policy tightening are safe to
  keep. Restore from `pg_dump`/PITR only for data loss.
- **Firewall:** capture the current config first (`get_firewall_config` / `vercel api GET`) and
  keep the JSON to re-`PUT` on rollback.

## 12. Remaining owner actions

1. **Approve production cutover** (fast-forward `main` to `680e633`).
2. **Apply the Vercel WAF** (connector lacks scope — 403): run the reviewed command in
   `docs/admin/vercel-firewall.md` (path fixed). Capture the existing config first for rollback.
3. **Replace the temporary owner password** via Settings → Password.
4. **Enable leaked-password protection** + min-strength in Supabase Auth (dashboard/Pro).
5. **Physical mobile test** over Wi-Fi + cellular (emulated only so far).
6. **Take a database + Storage backup** before cutover (Free plan has no PITR).
7. Decide on HSTS `includeSubDomains`/`preload` (affects other `*.blkpvnthr.com` codebases).
8. Provide credentials/authorization for any integrations to be activated (Google/GitHub/DocuSign/Resend).

## 13. Per-requirement classification (spec vs build)

| Requirement | Status |
|---|---|
| Authentication / MFA / RLS / RBAC | implemented-tested |
| Record modules CRUD (16) + audit + scope + concurrency | implemented-tested |
| Dashboard (DB-driven metrics) | implemented-tested |
| Audit Logs viewer | implemented-tested |
| Tasks | implemented-tested |
| Grant Readiness Center (baseline + configurable requirements) | implemented-tested |
| Settings (profile/password/MFA/security/org/users-roles) | implemented-tested |
| Export: CSV/XLSX/DOCX | implemented-tested |
| Export: PDF / Google / history / signed-URL / retention | not-implemented |
| Document Vault (full application) | not-implemented (substrate only) |
| Funding advanced workflow | not-implemented |
| Integrations (Google/GitHub/DocuSign/Resend) | not-implemented |
| Calendar / Notifications | not-implemented (deferred) |
| Clean DB replay / fresh provisioning | implemented (CI smoke test recommended) |
| User deletion / GDPR path | implemented-tested |
| Automated CI test gate for admin | not-implemented (test scripts exist, not in CI) |
| DDoS / WAF firewall | pending-owner-auth (config staged + path-fixed) |
| Secret hygiene | implemented-tested |
| Public marketing site (no regression) | implemented-tested |
| Security controls (cookies/CSRF/headers/rate-limit) | implemented-tested (hardening notes in §10) |
| Mobile accessibility | implemented-not-tested (emulated; physical pending) |
| Production promotion | pending-owner-auth (prohibited until approved) |
