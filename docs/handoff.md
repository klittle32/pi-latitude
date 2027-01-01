# Latitude: context for a fresh session

This is a portable decision record from the original experiment, not a live status dashboard. The origin project's Hindsight bank may not be available here. Use this repository, `git log`, and `gh issue list --state all` as the baseline. Check current state before acting. If a new project bank is enabled, retain these decisions there, not the old session logs.

## What Kyle wants

- Ship a Pi companion that reproduces the manual combination of short `--system-prompt`, project policy and external Freehand. The two exact reference files are in `docs/reference/`. Keep them unchanged. No dependency on the original workspace, repository instructions or Hindsight at runtime.
- Give the model discretion. Preserve user requirements, important decisions and evidence. Correctness and continuity outrank cache reuse. Never tune to a cache-hit target. The original long session showed repeated recovery without native compaction, not proof of recall or causality. See [research](research.md).
- Standalone mode must not advertise a nonexistent meter. Do not manipulate transcripts or compaction in v1. After the companion proves itself, work toward one install with optional integrated memory and one writer. See [integration](integration.md). Hindsight is separate.
- Native TypeScript and Effect v4 throughout. Use the [LACP baseline](development/tooling.md), not a generic TypeScript stack. Prefer Effect primitives; keep host interop at boundaries. Use current stable compatible versions, committed exact pins, and a matching read-only `.repos/effect` subtree. No v3 patterns, no lint bypasses.

## Where to resume

The companion is implemented. Milestones 1–4 and [#16](https://github.com/klittle32/pi-latitude/issues/16) are complete. The package is still private. Verify current state via `git status`, `git log`, `gh issue list --state all` and `gh run list`. Follow the [verification skill](../.agents/skills/verify-latitude/SKILL.md) from a clean checkout. Do not replace the isolated worker pool or use live sessions.

- `src/index.ts` registers Pi hooks, flags and inspection. `src/runtime.ts` scopes `src/assets.ts` and the effectful session decisions in `src/session.ts`. Follow the [100% Effect contract](agents/effect-guidance.md) even for deterministic helpers. `src/config.ts`, `src/prompt.ts`, `src/projection.ts`, `src/policy.ts` and `src/inspection.ts` hold the decisions. Read [the two-phase design](architecture.md) before changing hooks.
- `test/recording.ts` is the offline Pi harness; `test/controls.test.ts` and `test/paired.test.ts` are the reference comparisons. `test/freehand.test.ts` is a probe, not the product test. Keep the reference files immutable and never commit raw captures.
- The first development swarm finished its assignments. Operational record: Vercel Board `pi-latitude/general`, run `latitude-0101-1LH1`, shared issue threads under `pi-latitude/issues/{foundation,prompt,freehand,config,install}`. Posts don't wake agents. Use a fresh run ID and verify recipients via native Pi messages. No listener or runtime Board dependency is needed.

## Next gate

[#17](https://github.com/klittle32/pi-latitude/issues/17) has [an Astra xhigh pilot and one ten-cleanup stress run](astra-pilot.md), not a completed matched long-session evaluation. Get approval for additional spend and scope before scaling up. Follow [the protocol](research.md); retain only sanitized results. [#18](https://github.com/klittle32/pi-latitude/issues/18) still needs those findings and final compatibility documentation. Do not tag or publish [#19](https://github.com/klittle32/pi-latitude/issues/19) without maintainer approval. Integrated memory remains a separate, post-release decision.
