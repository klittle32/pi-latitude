---
name: verify-latitude
description: Verify Latitude development changes, check Pi discovery and package boundaries, or collect evidence before merge. Distinguish toolchain checks from actual model behavior.
---

# Verify Latitude

Use the existing harness from the repository root. Do not load a development extension into the user's active Pi instance. Never target an actual Freehand transcript. Keep disposable projects and Pi homes outside the checkout; remove only resources created for this run.

1. On a clean checkout run `pnpm install --frozen-lockfile`, then `pnpm verify`. It patches local tooling, type-checks, runs Oxlint and dprint, enforces Effect rules and runs Vitest. Use `pnpm exec vitest run test/discovery.test.ts` to isolate discovery and reference checks.
2. For distribution changes run `pnpm pack --pack-destination <temporary-directory>` and `tar -tzf <archive>`. Confirm the Pi entry and both reference documents are present. Reject `.repos`, test fixtures, agent skills or developer scripts. See `.github/workflows/verify.yml`.
3. Report which tiers ran. Loading the manifest entry with real Pi proves discovery only. It does **not** prove a packed install, hook behavior, the final provider request, Freehand interoperability or model behavior. The recording provider and packed-install fixtures are pending; do not substitute a live user session.
4. Model evaluations require separate approval for cost and data use. Follow `docs/research.md` when authorized. Report revision, tool versions, command outcomes, uncovered tiers and sanitized failures. Never include raw requests, home paths, credentials or transcripts in evidence.
