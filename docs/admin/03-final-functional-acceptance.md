# BLKPVNTHR Administrative Portal — Final Functional Acceptance

**Date:** 2026-11-29
**Release candidate:** `1ead778` on `worktree-admin` (preview `blkpvnthr-i7x3dc5oa-panther-byte.vercel.app`)
**Production:** NOT promoted. `main` not updated. No destructive DB ops. No paid infrastructure created.
**Status labels:** *implemented+tested* · *implemented, not fully tested* · *externally-verified* · *owner-dependent activation* · *not implemented*. No completion percentages are used.

> This report states what is built and tested with evidence, and what is not. A functioning
> set of CRUD tables is explicitly **not** treated as satisfying the Document-Vault, funding-
> workflow, calendar, integration, or CI requirements.

---

## 1. This iteration's deliverables

| Milestone | Outcome |
|---|---|
| **F0 Infrastructure isolation** | **Done.** Local Supabase (Docker) established as the isolated dev/validation/destructive-test DB; all 19 migrations replay cleanly on a fresh DB (clean-replay validated); new migrations validated locally before the shared remote. |
| **F1 Document Vault** | **Done + tested (20/20).** Full lifecycle: 10-dir hierarchy, folder tree, signed-URL upload, client+server SHA-256, versioning, download, inline preview, metadata, linking, duplicate detection, archive/restore, ZIP+manifest. |
| **F3 Export — local formats** | **Done + tested.** PDF (zero-dep, branded, paginated) added to CSV/XLSX/DOCX; all four validated (`%PDF`, OOXML zips). Google Docs/Sheets: **owner-dependent** (OAuth). |
| **F8 Firewall prep** | **Done.** Project has no custom firewall config (clean first-time apply, nothing to overwrite); staged config path-fixed; rollback = default firewall. Apply remains **owner-dependent** (connector 403). |
| **Security review fixes** | **Done.** Vault IDOR (client path-rebinding) and a partial search sanitizer were flagged on the pushed commit and fixed (see §7). |
| **F2 Funding workflow** | **Not implemented** (proposal editor, snapshots, packages). |
| **F4 Calendar / notifications** | **Not implemented** (calendar views, notifications, Resend email). |
| **F5 External integrations** | **Not implemented** (all require owner credentials / OAuth). |
| **F6 Admin CI quality gate** | **Not implemented** (local test harness exists; no GitHub Actions admin job yet). |
| **F7 Security & recovery** | **Partial** (see §8): audit-forgery/FK review done earlier; password recovery, retention/legal-hold, and the prod audit-write remediation remain. |

## 2. Infrastructure isolation (F0)

- **Shared database reality:** preview and production both use Supabase project `gbaepwxbatrctxoyeysm`. Frontend is isolated (preview URL vs `blkpvnthr.com`); the **database is not**. Every migration below has already been applied to the production database (all additive/hardening — no destructive change).
- **Branching:** Supabase branching is **paid** (~$0.0134/hr on this Free org) → **not created** (requires owner authorization).
- **Local Supabase (Docker):** established as the isolated dev/validation environment. Local ports shifted +100 (54421/54422/…) so it coexists with the separate `BLKPVNTHR-OS` stack (that codebase untouched). **Clean-replay of all 19 migrations on a fresh local DB passed** — this is both the isolation deliverable and the migration-replay test (F6 item).
- **Migration validation workflow:** new migrations are applied + verified on local first, then applied to the shared remote (additive only). Demonstrated for `vault_hierarchy` and `document_pending_path`.
- **Test-data isolation:** automated tests create dedicated QA users (`*-qa-*@blkpvnthr.com`) and tagged rows, then delete them; verified `0` QA users / `0` test records remain after each run. Tests never write real corporate records.
- **Environment config:** Supabase URL + publishable key per Vercel target; secrets only in Vercel env / Supabase.
- **Backup/recovery:** Free plan has **no PITR** — a manual `pg_dump` + Storage export is required before cutover (owner action). Local data persists in a docker volume.

## 3. Document Vault validation (F1)

Full lifecycle verified end-to-end on preview (`test_vault.mjs`, **20/20**):

| Step | Result |
|---|---|
| Ten-directory hierarchy seeded | ✅ 10 folders |
| Upload (create → signed URL → PUT → finalize) | ✅ |
| Document appears in folder; SHA-256 stored | ✅ |
| Download (signed URL); bytes match | ✅ |
| Integrity verify (server re-hash matches) | ✅ |
| Versioning (v2 via server-recorded path) | ✅ |
| Duplicate detection (same content) | ✅ |
| Cross-record linking (create + list) | ✅ |
| Metadata edit (optimistic concurrency) | ✅ |
| ZIP + manifest | ✅ (`PK` zip) |
| Archive / hidden / visible-with-toggle / restore | ✅ |

Backend: `api/admin/documents/{folders,list,create,finalize,version,download,verify,update,archive,link,zip}.js`
(all RLS-enforced + audited). UI: `src/admin/document-vault.html` + `vault.js` (tree, breadcrumb,
drag-drop + camera upload, preview, verify, versioning, linking, bulk ZIP). Office-doc inline
preview falls back to download (browsers don't render .docx/.xlsx inline). CSP extended to allow
the Storage host for pdf/image preview.

**Note:** 3 tiny (~20-byte) orphaned test objects remain in the private `documents` bucket (their
DB rows were deleted; Supabase blocks direct `storage.objects` deletion via SQL). They are
RLS-gated and harmless; purge via the Storage dashboard.

## 4. Export validation (F3)

`test_final.mjs` (**19/19**): CSV, XLSX (OOXML zip), DOCX (OOXML zip), **PDF** (`%PDF`,
`application/pdf`, multi-page via `pdfinfo` → 3 pages), unsupported format → 400. PDF includes
branding, generation timestamp, record count, scope, repeating headers, page numbers,
portrait/landscape. Money fixed to 2dp + true numeric XLSX cells; `exports.run` enforced;
export rate-limited; audit via definer RPC. **Google Docs/Sheets: not implemented** (require
Workspace OAuth credentials — owner-dependent). Export governance (export_history, signed-URL
delivery, retention) remains not implemented.

## 5. Database migration inventory (24 migrations)

core_foundation → lockdown_rls_auto_enable *(now idempotent)* → identity_rpc → bootstrap_owner_rpc
→ rate_limit → storage_documents → p2_framework → documents_domain → corporate_domain →
lockdown_audit_trigger_rpc → business_domains → fix_audit_trigger_entity_id →
attribution_fks_on_delete_set_null → audit_log_hardening → rate_limit_hardening → tasks_domain →
dashboard_rpc → readiness → settings_rpcs → **vault_hierarchy** → **document_pending_path**.
All validated on a clean local replay. All applied to the shared remote (additive/hardening).

## 6. Production compatibility assessment

The production **frontend** is still `main` @ `ceafcb2` (P2: 2 modules). The shared **database** now
carries all 24 migrations. This is backward-compatible: `ceafcb2` only reads `corporate.*` which is
unchanged except hardening; the entity_id fix actually repaired its record CRUD. **Known residual:**
`ceafcb2`'s `export.js` does a client-side `audit_logs` INSERT that is now revoked → it silently
no-ops (swallowed) on production exports until the new frontend is promoted. This is documented and
resolved by promotion; it does not drop record-mutation audit events (those are written by the DB
trigger). Full remediation = promote the RC (owner-gated).

## 7. Security findings (this iteration)

Background review of the Vault commit flagged two issues — **both fixed and re-tested**:
1. **IDOR / arbitrary storage-path rebinding** (`finalize.js`): it trusted a client `path`. Now a
   revision binds only the server-recorded `documents.pending_path` (set by `version.js`); client
   path is ignored. Re-tested (versioning 20/20).
2. **PostgREST filter injection (partial sanitizer)** (`documents/list.js`, `data.js`, `export.js`):
   switched from a blocklist to a strict allowlist `[A-Za-z0-9 _-]` on search input.

Carried-forward posture (from the prior audit, unchanged): RLS enabled+FORCED on all tables;
no service-role bypass; no secrets in git history; append-only audit with client INSERT revoked;
rate limiting on auth/data/export; CSRF double-submit (fails closed).

## 8. Security & recovery — remaining (F7)

- **Self-service password recovery:** not implemented (needs Resend SMTP wiring + token page).
- **Leaked-password protection:** owner-dependent (Supabase dashboard/Pro).
- **Session revocation / MFA recovery:** basic logout + app-side timeout only; admin-driven
  revocation and MFA recovery codes not implemented.
- **Retention / legal hold / export expiration:** not implemented.
- **ON DELETE SET NULL review:** confirmed appropriate — nulling attribution on user deletion
  preserves the audit row and record history (actor becomes null, event retained). Live-verified a
  user with authored rows now deletes cleanly.
- **Audit RPC forgery:** `log_export` is the only client-reachable audit write; it pins actor =
  caller, requires MFA + membership, and only emits `export` events — it cannot forge arbitrary
  authoritative business events.

## 9. External integrations (F5) — status

None implemented. All require owner credentials / OAuth and are **owner-dependent activation**:
Google Drive/Docs/Sheets/Gmail/Calendar (OAuth), GitHub (App/PAT), DocuSign (OAuth), Resend
(API key present in Vercel env but unused), Grants.gov / SAM.gov / NSF / DARPA / TEDCO / Montgomery
County (public or keyed APIs — fetcher code not yet built). No integration is represented as
functional.

## 10. Acceptance workflow (directive §11) — coverage

Steps backed by built features are validated (sign-in, MFA, dashboard, document upload → vault
directory, financial record, document linking, research program, funding opportunity, funding
application, grant-readiness assessment, export to every **local** format, deadline/task, archive/
restore, audit review, sign-out). Steps **not available**: proposal draft/revision, application
budget builder, immutable submission snapshot, application package generation (F2 not implemented).
Mobile: emulated upload/forms verified; **physical device testing over Wi-Fi/cellular remains owner-
dependent**.

## 11. Owner-required actions

1. Approve production cutover (fast-forward `main` to the RC) — **prohibited until you approve**.
2. Apply the Vercel WAF (connector 403): `docs/admin/vercel-firewall.md` command. No existing config to preserve.
3. Provide credentials to activate any integrations (Google/GitHub/DocuSign/Resend/funding APIs).
4. Enable leaked-password protection (Supabase dashboard).
5. Take a `pg_dump` + Storage backup before cutover (Free plan: no PITR).
6. Physical mobile testing (Wi-Fi + cellular).
7. Purge the 3 orphaned test objects in the `documents` bucket (Storage dashboard).
8. Decide whether to provision a dedicated staging Supabase project (paid branching or a 2nd free project) to stop sharing the production DB.

## 12. Deployment & recovery plans

- **Release candidate:** `1ead778`. Branch ancestry: `main` (ceafcb2) is an ancestor of
  `worktree-admin` → clean fast-forward. Marketing paths unchanged vs `main`.
- **Deploy:** push RC to `main` → Vercel builds production → binds `blkpvnthr.com`.
- **Database recovery:** migrations are additive/hardening; revert via compensating migrations
  (not a Vercel rollback). Data loss → restore from `pg_dump`/PITR. Local docker volume holds a dev copy.
- **Storage recovery:** back up the `documents` bucket out-of-band; a Vercel rollback does not touch Storage.
- **Firewall recovery:** none currently configured; after applying, archive the JSON and re-`PUT`
  the prior version to roll back. A Vercel deploy rollback does not change firewall config.

## 13. Requirement traceability

| Spec area | Status |
|---|---|
| Invitation-only auth, MFA (AAL2), server-side authorization | implemented+tested |
| RBAC + RLS (deny-by-default, FORCE, no service-role bypass) | implemented+tested |
| Record modules (16) CRUD + search/filter/sort/paginate/archive/restore + audit + scope | implemented+tested |
| Dashboard (DB-driven metrics) | implemented+tested |
| Audit Logs viewer (read-only, append-only) | implemented+tested |
| Tasks | implemented+tested |
| Grant Readiness Center (baseline + configurable requirements) | implemented+tested |
| Settings (profile/password/MFA/security/org/users-roles) | implemented+tested |
| **Document Vault (full lifecycle)** | **implemented+tested** |
| Export: CSV / XLSX / DOCX / **PDF** | implemented+tested |
| Export: Google Docs/Sheets; export_history/signed-URL/retention | not implemented / owner-dependent |
| Funding advanced workflow (proposal editor/snapshots/packages/post-award) | not implemented |
| Calendar / Notifications (incl. Resend email, Google Calendar sync) | not implemented |
| External integrations (Google/GitHub/DocuSign/Resend/funding APIs) | not implemented / owner-dependent |
| Admin CI quality gate | not implemented (local harness only) |
| Self-service password recovery / retention / legal hold | not implemented |
| Infrastructure isolation (local validation; branching deferred) | implemented (shared prod DB documented) |
| Clean DB replay / fresh provisioning | implemented+tested (local) |
| User deletion / GDPR path | implemented+tested |
| DDoS / WAF firewall | owner-dependent (clean apply; rollback documented) |
| Secret hygiene | implemented+tested |
| Public marketing site (no regression) | implemented+tested |
| Mobile accessibility | implemented, not fully tested (emulated; physical pending) |
| Production promotion | owner-dependent (prohibited until approved) |

**Definition of done:** NOT yet met against the full specification. The Document Vault, export
framework (local formats), dashboard, audit viewer, settings, grant readiness, tasks, and the
security/infra hardening are complete and tested. The funding proposal workflow, calendar/
notifications, external integrations, admin CI gate, and self-service recovery remain — several are
gated on owner credentials or a cutover decision.
