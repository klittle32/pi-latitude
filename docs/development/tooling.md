# Scaffolding baseline

Use [LACP at f689275](https://github.com/klittle32/lacp/tree/f689275f0d2629279b5ce1855e4069c6733770b9) for conventions, not dependency pins. Keep pnpm and Pi's source-loading model. Do not copy ACP-specific dependencies, build steps, suppressions or fixture exceptions.

- Adapt `tsconfig.json` for native TypeScript, strict optional/index checks, unused declarations, erasable syntax and the Effect language service. Validate the current `effect-tsgo patch --typescript --oxlint` workflow in an isolated pnpm installation; never mutate shared caches or require consumers to patch their toolchain.
- Adapt `.oxlintrc.json` with `@effect/tsgo` recommended and effect-native presets, type awareness, denied warnings and unused directives as errors. Use `oxlint --disable-nested-config` and dprint with pinned plugins. Exclude the [reference tree](vendored-source.md) explicitly.
- Adapt the intent of `scripts/banned-effect.ts`, `check-suppressions.ts`, `check-rules.ts` and `check-agent-mistakes.ts`. Test aliased and indirect access, suppressions without rationale and drift when new Effect-native diagnostics ship. Reject bypasses; document narrowly scoped host exceptions in AGENTS.md. Run these checks as part of `pnpm verify` locally and in CI.
- Requery stable releases at scaffolding, check peer ranges and patched diagnostics together, then pin exact compatible versions and commit the lockfile. Record any compatibility holdback. Use runtime dependencies for imported runtime libraries, not LACP's bundled CLI layout.

Registry snapshot for planning only (2027-01-01), not a tested compatibility matrix:

| Package | LACP | Stable candidate |
| --- | --- | --- |
| effect, @effect/vitest, @effect/platform-node (if needed) | 4.2.1 | 4.2.3 |
| @effect/tsgo | 0.78.0 | 0.81.1 |
| typescript | 7.0.2 | 7.1.2 |
| oxlint | 1.97.0 | 1.100.0 |
| oxlint-tsgolint | 7.0.2009 | 7.1.2000 |
| dprint | 0.67.1 | 0.67.2 |
| @dprint/json | 0.28.3 | 0.28.4 |

Also recheck Vitest, Node types and dprint's Markdown and TypeScript plugins even if unchanged today.
