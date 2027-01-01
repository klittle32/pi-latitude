---
name: verify-latitude
description: Verify Latitude development changes, check Pi discovery and package boundaries, or collect evidence before merge. Distinguish toolchain checks from actual model behavior.
---

# Verify Latitude

Use the existing harness from the repository root. Do not load a development extension into the user's active Pi instance. Never target an actual Freehand transcript. Keep disposable projects and Pi homes outside the checkout; remove only resources created for this run.

1. On a clean checkout run `pnpm install --frozen-lockfile`, then `pnpm verify`. It patches local tooling, type-checks, runs Oxlint and dprint, enforces Effect rules and runs Vitest. Use `pnpm exec vitest run test/discovery.test.ts` to isolate discovery and reference checks.
2. For distribution changes run `pnpm pack --pack-destination <temporary-directory>` and `tar -tzf <archive>`. Confirm the Pi entry and both reference documents are present. Reject `.repos`, test fixtures, agent skills or developer scripts. See `.github/workflows/verify.yml`.
3. For provider behavior run `pnpm exec vitest run test/recording.test.ts test/controls.test.ts`. Use `openRecording` in `test/recording.ts`, not a live session. It loads extension factories into a real Pi SDK session, binds print mode, uses in-memory credentials and an offline faux model, and captures the replayed system sections and ordered tool declarations inside the provider callback. Removing `grep` from the actual next request must break the comparison. Do not log captures or include them in assertion diffs.
4. Keep these fixtures sequential within each isolated Vitest worker: `vitest.config.ts` replaces the parent environment before worker startup (Pi checks provider availability even offline). Do not override the pool. CI sets a synthetic parent canary that must not reach the worker. The harness temporarily redirects Pi's home during host calls. Scope each fixture to close the session and model runtime and delete temporary directories even on failure. Discovery, an SDK request, a packed install, real Freehand interoperability and model behavior are separate claims; report which ran.
5. Model evaluations require separate approval for cost and data use. Follow `docs/research.md` when authorized. Report revision, tool versions, command outcomes, uncovered tiers and sanitized failures. Never include raw requests, home paths, credentials or transcripts in evidence.
