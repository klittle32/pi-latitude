import { assert, layer } from "@effect/vitest"
import { Config, ConfigProvider, Effect } from "effect"
import { select, type Selection } from "../src/config.ts"

const implicit: Selection = { _tag: "Enabled", profile: "latitude", source: "implicit" }
const invalid: Selection = { _tag: "Invalid" }
const off: Selection = { _tag: "Off" }
const cases: Array<[string, unknown, unknown, Selection]> = [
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
  ["null off", null, "latitude", invalid],
  ["string off", "true", "default", invalid],
  ["numeric off", 0, undefined, invalid],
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

  for (const [label, offValue, profile, expected] of cases) {
    it.effect(label, () => Effect.gen(function*() {
      assert.deepStrictEqual(yield* select(offValue, profile), expected)
    }))
  }
})
