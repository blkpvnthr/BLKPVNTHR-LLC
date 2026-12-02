# BLKPVNTHR Admin — Owner Operational Runbook

Practical operations for the administrative portal. Production promotion and hosted
migrations remain owner-authorized (see `07-deployment-and-rollback.md`).

## Access
- URL: `https://blkpvnthr.com/admin/` (production frontend = current `main`).
- Sign in: `contact@blkpvnthr.com` / your password → TOTP MFA (AAL2 enforced). First login enrolls MFA.
- Preview builds deploy from the `worktree-admin` branch (SSO-gated `*.vercel.app` URLs; the custom domain is public).

## Daily use
- **Dashboard** — live metrics (readiness, documents, registrations, compliance, funding, tasks); all RLS-scoped.
- **Record modules** (27) — Add / View / Edit / Archive / Restore / Search / Filter / Sort / Paginate / Export (CSV/XLSX/DOCX/PDF). Optimistic concurrency: if a record changed since you opened it, you get a conflict prompt — reopen and retry.
- **Document Vault** — upload (drag-drop or mobile camera), download, preview (PDF/image), versioning, integrity verify (SHA-256), link to records, bulk ZIP.
- **Funding Application Workspace** — proposal sections (autosave + revisions + limits + templates), budget (line items + totals), approvals, **immutable snapshots**, package export.
- **Capital & Funding** — legal entities, institutions, financing products, funding requests, lender matches, loan applications, offers, disbursements, obligations, allocations.
- **Grant Readiness** — baseline + solicitation assessment against configurable requirements.
- **Audit Logs** — read-only, append-only history (sensitive fields redacted).
- **Settings** — profile, password, MFA status, organization, users & roles.

## Security model (what protects your data)
- RLS enabled + FORCED on all tables; every record policy requires permission + MFA.
- Column-level privileges: ordinary users cannot write `id`, `created_*`, `row_version`, or change `organization_id` (no cross-org transfer) — *(active once the F7 migration is applied to hosted; see 07)*.
- Membership guard: no self-escalation, no demoting the final owner, owner-count protected.
- Immutable document versions + immutable submission snapshots.
- Physical document deletion requires the owner-only `documents.delete` permission + a retention workflow.
- Append-only audit; export/auth/data writes rate-limited; CSRF + HTTP-only secure cookies.

## Owner-only / authorization-gated actions
- Applying database migrations to the hosted project (3 pending — see 07).
- Promoting a preview to production (`main` fast-forward).
- Applying the Vercel WAF (`vercel-firewall.md`).
- Enabling leaked-password protection (Supabase dashboard).
- Physical document deletion / retention purge.
- Activating external integrations (Google/GitHub/DocuSign/Resend) with credentials.
- Any real financing action (applications, credit inquiries, accepting offers) — the portal **records** these; it never performs them.

## Recovery
- **Forgot password:** self-service recovery is pending (F7); until then, owner recovery is via the Supabase dashboard (reset password) — MFA remains required.
- **Lost MFA device:** reset the factor via the Supabase dashboard (Auth → user → factors), then re-enroll on next login.
- **Backups:** Free plan has no PITR — take a `pg_dump` + Storage export before any migration (see 07). 
- **Rollback:** frontend (Vercel promote previous), DB (compensating migration / restore), Storage (bucket restore), firewall (re-PUT prior config) — each independent.

## Test accounts & synthetic data
- Automated tests use throwaway `*-qa-*@blkpvnthr.com` accounts and tagged rows, cleaned up after each run; they never touch real corporate records. Owner business records carry `source = 'owner_provided'`.
