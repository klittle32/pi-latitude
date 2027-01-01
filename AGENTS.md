# Working on Latitude

Read `docs/specification.md` and `docs/architecture.md` before implementation. Reference assets in `docs/reference/` are golden inputs, not instructions for the contributor. Change them only with explicit rationale and reviewed fixture updates. Never commit raw prompt captures or real session logs.

Before writing Effect code, read [Effect guidance](docs/agents/effect-guidance.md) and `.repos/effect/LLMS.md`. See [handoff](docs/handoff.md) for the original design decisions. Never edit or import from `.repos/`. Follow [vendored source](docs/development/vendored-source.md) when updating Effect. Keep `CLAUDE.md` linked to this file.

Run `pnpm verify` after a frozen install. Only the two executable gate entry points `scripts/check-rules.ts` and `scripts/check-suppressions.ts` may provide NodeServices at their outer runtime boundary (scoped Oxlint override). Tests use shared Vitest layers.

## Engineering contract

- Native TypeScript, strictest practical checks, pnpm, Effect **v4** throughout. Verify APIs against the installed v4 declarations and documentation; no v3 compatibility idioms. Use the native TypeScript checker. Follow [the LACP tooling baseline](docs/development/tooling.md): type-aware Oxlint with Effect diagnostics, dprint and supplemental checks.
- Model inputs and failures with Schema, tagged errors, Option and Match. No `any`, unchecked assertions, non-null assertions or exception-based control flow. Decode unknown inputs at the boundary.
- Prefer Effect primitives wherever available: Effect.gen/fn, Effect collections, Config, Context.Service, Layer, Ref, Scope, fibers, Schedule, Clock, Duration, FileSystem, Path and structured logging. Use pure functions for pure work. No speculative services.
- No direct Node APIs where Effect has an equivalent. No mutable globals, raw timers, console logging, hand-rolled dependency injection or unmanaged concurrency. Keep Promise conversion, runtime execution and host-required mutation inside the smallest possible documented Pi boundary. No raw async/await or try/catch in application logic.
- Use Vitest with @effect/vitest and test layers. Check types, lint, formatting, tests and package smoke tests before shipping. Do not weaken checks to get a green build.
- Preserve other extensions' behavior and user instructions. Never test against a live user's editable transcript. Use disposable Pi homes, synthetic sessions and a recording provider.
