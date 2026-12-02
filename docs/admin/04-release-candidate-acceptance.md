# BLKPVNTHR Admin — Release Candidate Readiness (status)

**Date:** 2026-11-29 · **Branch:** `worktree-admin`. **RC tag `admin-v1.0-rc1` NOT created** — deliberately deferred: independently-executable milestones (F4, F5, parts of F7/F6) remain, so cutting it now would be a premature RC. This doc tracks readiness; companion docs hold the detail: `03` functional acceptance, `05` DB authorization audit, `06` capital & funding, `07` deployment/rollback, `08` owner runbook.

## Validation posture
- All new schema/logic validated on **local Supabase** (Docker); clean full-chain migration replay passes.
- **3 migrations pending hosted application** (`funding_workspace`, `authz_hardening`, `capital_funding`) + the `capital_seed_correction` — all **local only**, awaiting owner authorization. Hosted is current through `document_pending_path`.
- No `main` push, no production promotion, no paid infra, no second project.

## Consolidated requirement traceability

| Area | Status | Evidence |
|---|---|---|
| Auth / MFA / RLS / RBAC | implemented + tested | 03, 05; middleware + policies |
| 27 record modules (CRUD/search/sort/paginate/archive/restore/audit/export) | implemented + tested | 03; gateway tests |
| Document Vault (full lifecycle) | implemented + tested | 03 (20/20) |
| Exports CSV/XLSX/DOCX/PDF | implemented + tested | 03 (19/19) |
| Dashboard / Audit viewer / Grant Readiness / Settings / Tasks | implemented + tested | 03 |
| F2 funding workspace (proposal/budget/snapshots/package) | implemented + locally validated | 03 |
| F7 DB authorization hardening (column grants, triggers, membership, immutability, redaction) | implemented + locally validated | 05 (12/12) |
| Capital & Funding M1 core (10 entities + invariants + seed) | implemented + locally validated | 06 (6/6) |
| Owner funding records (7 intermediaries, SBA Lender Match, $20k) | implemented + locally validated | 06 |
| **Financial computation engine** (amortization/DSCR/runway/break-even/projections/scenarios) | implemented + tested | 06 (26/26) |
| F6 admin CI (migration replay, DB authz, finance, build, regression) | implemented + locally validated | `.github/workflows/admin-ci.yml` |
| F8 firewall preparation | prepared; owner-executed | `vercel-firewall.md`, 07 |
| F7 retention / legal holds / purge workflow / password recovery | **not implemented** | — |
| F7 audit-reader confidentiality + membership-concurrency negative tests | partial (redaction + final-owner done); expanded tests pending | 05 |
| Capital M2–M10 (amortization UI, comparison, projections persistence, gov contracts, accelerators, partnerships, funding intelligence, doc packages) | **not implemented** (engine ready) | 06 |
| F4 calendar / notifications (+ Resend) | **not implemented** | — |
| F5 external integrations (Google/GitHub/DocuSign/Resend/Grants.gov/SAM.gov) | **not implemented** (require credentials) | — |
| F6 browser/mobile + integration-adapter tests | **not implemented** | workflow TODO |
| Production promotion | requires owner authorization | 07 |

## Gate to cut `admin-v1.0-rc1`
Remaining independently-executable work (F4, F5 adapters + mock tests, F7 retention/recovery, Capital M2–M10 workspaces, F6 browser tests) → then: clean working tree, full version-controlled suite green, clean replay, security + financial-integrity qualification, documented external dependencies, then tag the exact validated commit.
