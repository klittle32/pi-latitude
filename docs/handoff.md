# Latitude: context for a fresh session

This is a portable decision record from the original experiment, not a live status dashboard. The origin project's Hindsight bank may not be available here. Use this repository, `git log`, and `gh issue list --state all` as the baseline. Check current state before acting. If a new project bank is enabled, retain these decisions there, not the old session logs.

## What Kyle wants

- Ship a Pi companion that reproduces the manual combination of short `--system-prompt`, project policy and external Freehand. The two exact reference files are in `docs/reference/`. Keep them unchanged. No dependency on the original workspace, repository instructions or Hindsight at runtime.
- Give the model discretion. Preserve user requirements, important decisions and evidence. Correctness and continuity outrank cache reuse. Never tune to a cache-hit target. The original long session showed repeated recovery without native compaction, not proof of recall or causality. See [research](research.md).
- Standalone mode must not advertise a nonexistent meter. Do not manipulate transcripts or compaction in v1. After the companion proves itself, work toward one install with optional integrated memory and one writer. See [integration](integration.md). Hindsight is separate.
- Native TypeScript and Effect v4 throughout. Use the [LACP baseline](development/tooling.md), not a generic TypeScript stack. Prefer Effect primitives; keep host interop at boundaries. Use current stable compatible versions, committed exact pins, and a matching read-only `.repos/effect` subtree. No v3 patterns, no lint bypasses.

## Starting point at scaffold time

`src/index.ts` is a no-op discovery fixture. The local checks exercise the real Pi loader, Effect source version alignment and guardrails, **not** prompt behavior. The package is private to prevent accidental publishing; the GitHub repository is public. Run `pnpm install --frozen-lockfile` and `pnpm verify`. Read [AGENTS.md](../AGENTS.md), [specification](specification.md), [architecture](architecture.md) and [configuration](configuration.md). Consult the local verification skill. Check issue acceptance criteria and comments, not only titles.

## Recommended next slice

1. Check [#1](https://github.com/klittle32/pi-latitude/issues/1) and [#2](https://github.com/klittle32/pi-latitude/issues/2) against the scaffold and CI. Finish [#3](https://github.com/klittle32/pi-latitude/issues/3): a credential-free synthetic recording provider through real Pi in disposable homes. Prove the comparison catches a deliberately missing section or tool. Do not send a real API request.
2. Use that harness for [#5](https://github.com/klittle32/pi-latitude/issues/5) stock/manual controls before changing behavior. [#4](https://github.com/klittle32/pi-latitude/issues/4) covers scoped adapter state and lifecycle. Keep raw captures in memory only.
3. Pi 1.12.0's structured `customPrompt` path skips stock tool/rule/docs prose. Preserve actual executable declarations, peer contributions, skills and user context. Do not force an entire prompt string. Compare at the provider boundary. Do not assume an early `before_agent_start` handler sees a later Freehand section. Prove both orders in [#9](https://github.com/klittle32/pi-latitude/issues/9) before relying on detection.

Stop short of publishing, live evaluations or integrating a memory writer without a separate decision. Update this handoff when the starting point changes.
