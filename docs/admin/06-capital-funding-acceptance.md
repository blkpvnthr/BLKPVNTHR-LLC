# BLKPVNTHR Admin — Capital & Funding Acceptance (M1 core)

**Date:** 2026-11-29 · **Branch:** `worktree-admin` · **Validation:** local Supabase only; **NOT applied to hosted** (owner authorization required). No `main`, no production, no paid infra, no new project.

## Scope delivered (this iteration)

Capital & Funding **core lifecycle** in the already-exposed `funding` schema (reuses `funding.read/write`; no schema-exposure change), decimal-safe **integer-cents** money, and the owner-provided synthetic working-capital scenario. Migration `20261129160000_capital_funding.sql`.

| Entity (funding.*) | Module slug | Purpose |
|---|---|---|
| legal_entities | legal-entities | Legal entities / subsidiaries |
| institutions | institutions | Banks, CDFIs, microloan intermediaries, accelerators, agencies |
| financing_products | financing-products | Products (term loan, LOC, SBA microloan, grant, …) |
| funding_requests | funding-requests | Capital requests + use of funds |
| lender_matches | lender-matches | Identified prospects (**not** applications/approvals) |
| loan_applications | loan-applications | Formal applications + decisions |
| financing_offers | financing-offers | Offers for comparison/acceptance |
| disbursements | disbursements | Funds disbursed vs offers/awards |
| financing_obligations | financing-obligations | Outstanding repayment obligations |
| capital_allocations | capital-allocations | Allocation to initiatives (projected vs actual) |

All 10 are RLS-forced record modules on the shared DataTables/CRUD/export/audit framework (reached via the **Capital & Funding** nav group). The advanced grant **proposal editor remains the canonical proposal-authoring system** (F2); this layer covers debt/financing, not grant proposals.

## Synthetic seed (idempotent, fixed UUIDs — local only)

- **BLKPVNTHR LLC** legal entity (Maryland).
- **$20,000 Working Capital** funding request (`amount_requested_cents = 2000000`, status `open`).
- Institutions **Northeast Bank** and **Ready Capital**, both `verification_status = unverified` (no confirmed terms seeded).
- Two **lender matches** (request ↔ each institution), `match_status = 'identified'` with explicit fit notes stating they are *not applications or approvals*.
- The **seven microloan intermediaries** are **NOT fabricated** — their identities belong to the external Capital spec (not in context). They require the authoritative names before seeding; the `institutions` table + `institution_type = 'microloan_intermediary'` + `verification_status` support them once provided. (Owner-dependent data.)

## Financial integrity (§9)

- **Decimal-safe:** all money is `bigint` cents; no floats. (Test: money columns are bigint.)
- **Invariants (DB CHECK constraints):** non-negative amounts; `outstanding_cents <= principal_cents`; non-negative rates/terms/fees.
- **Projected vs actual:** `capital_allocations.is_projection` (default true) distinguishes illustrative projections from actuals; status enums distinguish request→match→application→offer→disbursement→obligation stages so pending requests aren't counted as cash, offers aren't counted as disbursed, etc. (Aggregation-layer double-counting prevention is enforced by stage filtering; a reporting/rollup layer is future work.)

## Test evidence (local)

`supabase/tests/capital_invariants_test.sql` via `scripts/run-db-tests.sh` — **6/6 PASS**:
seed $20k request present; 2 lender matches (identified); institutions unverified; negative amount rejected; outstanding≤principal enforced; money is bigint cents. All record tables also pass the F7 authorization suite (column grants, immutability) and the clean full-chain migration replay.

## Status classification

- **Implemented + locally validated:** 10 core entities, modules, invariants, synthetic seed.
- **Requires owner authorization:** applying the migration to the hosted DB; the 7 intermediary identities.
- **Not implemented (next tranche):** amortization schedules, loan comparison/ranking UI, repayment schedule generation, financial projections/version history, government-contract/accelerator/partnership/funding-intelligence modules, a consolidated capital dashboard rollup. These extend the same framework.

## Not a financial action

No test or seed creates a real obligation, authorizes a credit inquiry, or submits an external application. Lender matches are prospect records only.
