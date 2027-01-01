# Scaffolding baseline

Use [LACP at f689275](https://github.com/klittle32/lacp/tree/f689275f0d2629279b5ce1855e4069c6733770b9) for conventions, not dependency pins. Keep pnpm and Pi's source-loading model. Do not copy ACP-specific dependencies, build steps, suppressions or fixture exceptions.

- Adapt `tsconfig.json` for native TypeScript, strict optional/index checks, unused declarations, erasable syntax and the Effect language service. Validate the current `effect-tsgo patch --typescript --oxlint` workflow in an isolated pnpm installation; never mutate shared caches or require consumers to patch their toolchain.
- Adapt `.oxlintrc.json` with `@effect/tsgo` recommended and effect-native presets, type awareness, denied warnings and unused directives as errors. Use `oxlint --disable-nested-config` and dprint with pinned plugins. Exclude the [reference tree](vendored-source.md) explicitly.
- Adapt the intent of `scripts/banned-effect.ts`, `check-suppressions.ts`, `check-rules.ts` and `check-agent-mistakes.ts`. Test aliased and indirect access, suppressions without rationale and drift when new Effect-native diagnostics ship. Reject bypasses; document narrowly scoped host exceptions in AGENTS.md. Run these checks as part of `pnpm verify` locally and in CI.
- Requery stable releases at scaffolding, check peer ranges and patched diagnostics together, then pin exact compatible versions and commit the lockfile. Record any compatibility holdback. Use runtime dependencies for imported runtime libraries, not LACP's bundled CLI layout.

## Scaffold decisions

The lint gates and tests adapt LACP under [its MIT notice](../../LICENSE.lacp). No ACP fixture exemptions, environment capture escape hatch or Letta-specific mistake checks. Latitude-specific regressions are checked via Vitest and package contents in CI. No `prepare` hook: `pnpm verify` runs `pnpm patch:tools` explicitly so Git installs do not patch user tooling. Run it once before using standalone `pnpm check` or `pnpm lint`. The copy import method isolates patched binaries from the shared pnpm store. Use `pnpm format` for formatting; golden assets are excluded.

Registry comparison at scaffolding (2027-01-01); `package.json` and the lockfile are authoritative:

| Package                                                   | LACP     | Stable candidate |
| --------------------------------------------------------- | -------- | ---------------- |
| effect, @effect/vitest, @effect/platform-node (if needed) | 4.2.1    | 4.2.3            |
| @effect/tsgo                                              | 0.78.0   | 0.81.1           |
| typescript                                                | 7.0.2    | 7.1.2            |
| oxlint                                                    | 1.97.0   | 1.100.0          |
| oxlint-tsgolint                                           | 7.0.2009 | 7.1.2000         |
| dprint                                                    | 0.67.1   | 0.67.2           |
| @dprint/json                                              | 0.28.3   | 0.28.4           |

Also recheck Vitest, Node types and dprint's Markdown and TypeScript plugins even if unchanged today.

## 100% Effect contract

`pnpm lint` runs the strict TypeScript and Effect diagnostics together with the supplemental gates. `scripts/effect-standard.ts` visits parsed TypeScript rather than matching source snippets. It rejects standalone helper functions in the extension and tests, mutable bindings, imperative loops, common native collection/string calls in the domain, direct test cases outside `it.effect` and runtime escapes from the product adapter. `scripts/banned-effect.ts` checks restricted operations and aliases. `scripts/suppressions.ts` checks actual comment spans. `oxc-parser` is pinned development tooling; it is not installed as a runtime dependency.

The gates are regression checks, not a type proof for arbitrary JavaScript. Review every new operation for a lazy Effect return, every `Layer` for scoped ownership and every test for execution through `@effect/vitest`. The few synchronous callbacks in Oxc visitors and Pi fixtures implement external signatures. The package-manager launcher and CI orchestrate commands; the installation assertions themselves run as Effects. No domain helper may be hidden inside an untracked runtime call.
