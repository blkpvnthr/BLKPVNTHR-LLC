# Archive

## Week of 2026-11-23
Deployed NSF SBIR Phase I site (13pg, zero-dep) to prod after 16-agent adversarial audit (fixed 4 findings: aria-current, credibility-strip, stale form). Built zero-dep Node build system and deployed blkpvnthr.com to Vercel with 10+ content pages (home, legal, research, tech, commercialization). Provisioned admin portal infra on Supabase (schema/RBAC/RLS/Auth/TOTP/MFA/firewall) and initiated portal components (data gateway, CSV export, resource registry, frontend assets) with hardened auth UI (19/19 tests ✓). Expanded STRIX with 8 research-Q cards + 9th architecture; Phase 1 audit passed and form submission deferred to Phase 3.

## Week of 2026-08-11
Surveyed PantherByte bookkeeping dashboard architecture, documenting design system components (`.a-*` utilities, `[data-theme]` theming) and test infrastructure (UMD dual-mode modules, node --test). Identified ES5 IIFE patterns and integer-centric amount handling. Restored blkpvnthr.com by restructuring directory layout, redeploying, and removing www branch pin; site now live.

## 2026-08-23
Diagnosed blkpvnthr.com offline (150.136.62.159). Researched reserved IP persistence and recommended preventive reserved IP to avoid DNS orphaning. Proposed deploy/deploy.sh hostname update.
```