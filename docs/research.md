# Evidence and evaluation

## What motivated this project

One exploratory parent session using the [short prompt](reference/latitude.md), [project policy](reference/context-management.md) and standalone Freehand ran for more than 15 hours of elapsed time. At one snapshot it had 2,157 assistant turns, 50 successful model-initiated cleanups, one rejected edit corrected on the next turn, and no recorded native compactions. Peak reported use was 86.1% of 272,000 tokens. All 12 user messages remained. This was not a test of Latitude code.

The log shows space recovery, not necessarily recall or better work. Some large deletions used age and size rather than meaning. Elapsed time included waits. No matched control was run. Do not infer causality or publish private session contents.

## Evaluation protocol

1. Pin Pi, model, Freehand revision, project inputs and tool responses. Use separate disposable homes. Compare stock Pi, the manual reference, Latitude with the peer and Latitude alone. Repeat matched tasks and report run counts and variance.
2. For the reference, launch Pi with `--system-prompt` pointing to `docs/reference/latitude.md` and copy the reference policy to the fixture project's AGENTS.md. For the companion arm remove only that fixture policy. Record provider-bound sections with a synthetic recording provider, then run a separate authorized model evaluation.
3. Seed a decision, a user correction, an unresolved question and evidence needed later. Generate reproducible bulky output. After several cleanups, verify the result against those facts, count repeated investigations and check retained instructions. Review large deletions for lost evidence.
4. Report task correctness and continuity first. Then report peak context, turns above thresholds, validation failures, recoveries, native compactions, overflows, duration, cost and cache reuse. Use provider totals around edits for net changes; do not equate estimates with exact savings. No cache-hit target.
5. Block release on lost required facts, false capability claims or unexpected prompt/tool changes. Publish only sanitized aggregate results, limitations and reproduction steps. Reuse this protocol for integrated memory.
