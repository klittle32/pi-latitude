import { assert, layer } from "@effect/vitest"
import { Config, ConfigProvider, Effect, Option, Schema } from "effect"
import { select, Selection } from "../src/config.ts"
import { inspect } from "../src/inspection.ts"
import type { Run } from "../src/projection.ts"

const implicit: Selection = { _tag: "Enabled", profile: "latitude", source: "implicit" }
const invalid: Selection = { _tag: "Invalid", flag: "latitude-profile" }
const malformedOff: Selection = { _tag: "Invalid", flag: "latitude-off" }
const off: Selection = { _tag: "Off" }
const cases: ReadonlyArray<readonly [string, unknown, unknown, Selection]> = [
  ["omitted flags", undefined, undefined, implicit],
  ["explicit false", false, undefined, implicit],
  ["explicit latitude", undefined, "latitude", { _tag: "Enabled", profile: "latitude", source: "flag" }],
  ["stock profile", false, "default", { _tag: "Enabled", profile: "default", source: "flag" }],
  ["empty profile", false, "", invalid],
  ["blank profile", undefined, " \t", invalid],
  ["padded profile", undefined, " latitude ", invalid],
  ["wrong case", false, "Default", invalid],
  ["unknown profile", false, "other", invalid],
  ["null profile", false, null, invalid],
  ["boolean profile", undefined, true, invalid],
  ["array profile", undefined, ["latitude"], invalid],
  ["null off", null, "latitude", malformedOff],
  ["string off", "true", "default", malformedOff],
  ["numeric off", 0, undefined, malformedOff],
  ["malformed off beats invalid profile", "false", "other", malformedOff],
  ["off alone", true, undefined, off],
  ["off beats valid profile", true, "default", off],
  ["off beats unknown profile", true, "invalid", off],
  ["off beats malformed profile", true, {}, off]
]

// If select consults the ambient provider, omitted flags would unexpectedly disable Latitude.
const ambient = ConfigProvider.fromUnknown({ "latitude-off": true, "latitude-profile": "default" })
layer(ConfigProvider.layer(ambient))("Pi flag precedence", (it) => {
  it.effect("ignores the configured ambient provider", () => Effect.gen(function*() {
    assert.isTrue(yield* Config.Boolean("latitude-off"))
    assert.strictEqual(yield* Config.String("latitude-profile"), "default")
    assert.deepStrictEqual(yield* select(undefined, undefined), implicit)
  }))

  it.effect.each(cases)("%s", ([, offValue, profile, expected]) => Effect.gen(function*() {
    const actual = yield* select(offValue, profile)
    assert.deepStrictEqual(actual, expected)
    assert.deepStrictEqual(yield* Schema.encodeEffect(Selection)(actual), expected)
    assert.deepStrictEqual(yield* Schema.decodeEffect(Selection)(expected), actual)
  }))

  it.effect("does not admit raw values in diagnostic fields", () => Effect.gen(function*() {
    const decode = Schema.decodeUnknownEffect(Selection)
    yield* Effect.flip(decode({ _tag: "Invalid", flag: "not-a-flag" }))
    yield* Effect.flip(decode({ _tag: "Enabled", profile: "latitude", source: "other" }))
    yield* Effect.flip(decode({ _tag: "Enabled", profile: "other", source: "flag" }))
  }))
})

const reasons: ReadonlyArray<readonly [Run, string]> = [
  [{ base: "custom", memory: "pending", policy: "pending" }, "pending first request"],
  [{ base: "forced", memory: "unknown", policy: "skipped" }, "existing forced prompt takes precedence"],
  [{ base: "latitude", memory: "unknown", policy: "skipped" }, "unrecognized Freehand section; meter not confirmed"],
  [{ base: "latitude", memory: "active", policy: "duplicate" }, "reference policy already present"],
  [{ base: "default", memory: "active", policy: "conflict" }, "policy conflict; existing guidance preserved"]
]
const assets = { prompt: "Own prompt\n", policy: "Own policy\n" }

layer(ConfigProvider.layer(ambient))("Selection inspection", (it) => {
  it.effect("distinguishes a requested profile from a failed startup", () => Effect.gen(function*() {
    const choice = yield* select(false, "default")
    const status = yield* inspect("", choice, Option.none())
    assert.strictEqual(yield* inspect("  status ", choice, Option.none()), status)
    assert.strictEqual(
      status,
      `Latitude — own contributions only
Enabled: no
Requested: default
Effective: unchanged
Source: flag
Memory: not checked
Policy: skipped
Reason: startup failed; reinstall Latitude and reload Pi`
    )
    assert.strictEqual(yield* inspect("unknown", choice, Option.none()), "Usage: /latitude [status|prompt|policy]")
  }))

  it.effect.each(reasons)("explains a skipped policy: %j", ([run, reason]) => Effect.gen(function*() {
    assert.strictEqual(
      yield* inspect("policy", implicit, Option.some({ run, assets })),
      `Latitude policy skipped: ${reason}.`
    )
  }))

  it.effect("reconstructs contributions only for an enabled selection", () => Effect.gen(function*() {
    const run: Run = { base: "latitude", memory: "active", policy: "inject" }
    const session = Option.some({ run, assets })
    assert.strictEqual(yield* inspect("policy", implicit, session), assets.policy)
    assert.strictEqual(yield* inspect("prompt", implicit, session), assets.prompt)
    assert.strictEqual(yield* inspect("policy", off, session), "Latitude policy skipped: disabled by --latitude-off.")
    const choice = yield* select(false, "not-a-profile")
    assert.strictEqual(
      yield* inspect("prompt", choice, session),
      "Latitude prompt skipped: invalid profile; use latitude or default."
    )
  }))
})
