# Latitude v1 specification

Target: a Pi companion extension, distributed by npm and GitHub. These are acceptance requirements, not a release claim. See [current evidence](research.md). Start with Pi 1.12.0 and Freehand 0.1.0 as compatibility fixtures. Record the exact supported versions at release.

Engineering requirement: every operation, including deterministic domain work and tests, uses Effect v4. See the [Effect contract](agents/effect-guidance.md) for host boundaries.

## F01 — Base prompt

At `before_agent_start`, resolve the [configuration](configuration.md) against the current structured options. For the Latitude profile set `customPrompt` rather than returning a forced string. Use the [reference text](reference/latitude.md) when a meter is confirmed. Otherwise omit only the sentence beginning “The resource meter reports”. Never claim a capability based on installation alone.

Pi's custom prompt path also skips stock tools/rules/docs **prose**. This is expected CLI behavior. Do not change executable tool declarations, skills, appended prompts, model metadata, loaded project instructions or other extensions' sections. Test a real provider-bound request, not just the options object. Never concatenate a rendered full prompt into the preamble.

## F02 — Policy

Use the [reference policy](reference/context-management.md) verbatim as the canonical guidance. Interpret bands as [0,50), [50,65), [65,75), [75,85), [85,100]. The model uses the latest reported percentage. No timers, token estimator, threshold enforcement or edit loop in Latitude. Add one stable named section only when F03 permits. Do not generate per-turn statistics or timestamps in that section.

If the full policy already exists in loaded context or another section (normalize line endings and trailing whitespace), skip injection. If the same policy heading has different text, respect the existing policy and report the conflict. Never rewrite the user's files. A partial text match alone is not a duplicate.

## F03 — Capability detection

Resolve active, inactive or unknown per run. Prefer a supported capability signal. Test Freehand's structured `freehand` section as evidence, not arbitrary words in project text. Detect disabled and unavailable sessions. An absent section in an early handler does **not** establish absence. Test both registration orders from the first request, then reload, resume and switching sessions. Never infer activity from a transcript on disk.

Unknown or inactive: omit the policy and meter claim; show a reason. If order independence cannot be achieved with public APIs, capture a minimal reproduction, seek an upstream capability hook and explicitly narrow the supported configuration before release. Do not silently ship order-dependent behavior.

## F04 — Installation and lifecycle

A clean `pi install` from a packed distribution or Git must discover the extension and its assets outside this repository. No global Effect dependency, TypeScript build step for users, project edits or automatic Freehand installation. Support normal start, print mode, reload, session changes and shutdown without duplicate registration, leaked resources or stale capability state.

## F05 — Controls and coexistence

Implement the [precedence table](configuration.md). Opt-out must leave the provider request unchanged relative to Pi with the same other extensions. Invalid inputs produce actionable diagnostics, never partial prompt mutation. Respect another extension's forced prompt. Do not change tool selection, write transcripts, disable compaction or override Freehand flags.

## F06 — Inspection

`/latitude` and `/latitude status` show enabled state, requested/effective profile, source, memory capability, policy state and reasons for fallback or conflict. Before a run, distinguish pending from confirmed. `/latitude prompt` and `/latitude policy` show only Latitude's own contribution or explain why it is absent. Never expose other prompt content, credentials, paths from the live transcript or raw session data. Commands are read-only.

## F07 — Acceptance and release

Compare manual CLI + policy + Freehand against Latitude + Freehand using the same deterministic inputs. Compare the preamble, policy body, Freehand instructions and tool declarations separately. Allow only documented differences in section wrappers, placement and dynamic paths. Preserve unrelated instructions byte-for-byte. Separately compare disabled mode against stock Pi with the same peers.

Cover active, absent, disabled and unknown capability; both extension orders; profile overrides; user prompts; pre-existing policy; repeated turns; invalid config; and switching from active to inactive. Require no duplicated policy, false meter claims or changes to project files. Include a long-session continuity review per [research](research.md). Publish compatibility results and limitations before tagging a release.
