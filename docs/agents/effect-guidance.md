# Writing Effect in Latitude

Start with `.repos/effect/LLMS.md`. If missing, complete the [reference setup](../development/vendored-source.md) before implementing Effect code. Trace unfamiliar APIs through the matching release's `packages/effect/`, Node platform packages, `packages/vitest/` and `ai-docs/`. Check tests for error, interruption and resource lifetime semantics, not just happy-path signatures. Confirm exports against installed declarations.

The checkout is for reading only. Imports resolve through installed dependencies, never through `.repos/`. Preserve the [Pi adapter boundary](../architecture.md). Prefer typed host adapters over global exceptions. A new lint failure calls for checking the v4 idiom, not suppressing the rule. Keep any necessary host exceptions narrow, documented and covered by tests.
