import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { suppressionProblems } from "../scripts/suppressions.ts"

describe("suppression comments", () => {
  it.effect("accepts a reason and rejects a bare directive", () =>
    Effect.gen(function*() {
      assert.deepStrictEqual(
        yield* suppressionProblems("export const value = 1 // oxlint-disable-next-line no-console -- scratch log"),
        []
      )
      assert.lengthOf(yield* suppressionProblems("export const value = 1 // oxlint-disable-next-line no-console"), 1)
      assert.lengthOf(
        yield* suppressionProblems("export const value = 1 // @ts-expect-error the fixture is partial"),
        0
      )
      assert.lengthOf(yield* suppressionProblems("export const value = 1 // @ts-expect-error"), 1)
    }))

  it.effect("rejects inline silencing of the Effect-native rules even with a reason", () =>
    Effect.gen(function*() {
      const problems = yield* suppressionProblems(
        "const value = process.env.PATH // oxlint-disable-next-line effecttsgo/process-env -- the child needs PATH"
      )
      assert.strictEqual(problems.length, 1)
      assert.include(problems[0]?.message, "scoped .oxlintrc.json override")
    }))

  it.effect.each([
    "// @ts-nocheck legacy code",
    "// @ts-ignore unsafe assignment",
    "// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- temporary cast",
    "// oxlint-disable-next-line no-restricted-globals -- host code",
    "// oxlint-disable-next-line effecttsgo/strict-effect-provide -- test layer",
    "// \u0040effect-diagnostics-next-line strictEffectProvide:off -- test layer"
  ])("rejects type and runtime guard bypasses even with a rationale %#", (sample) =>
    Effect.gen(function*() {
      assert.lengthOf(yield* suppressionProblems(sample), 1, sample)
    }))

  it.effect.each([
    "// oxlint-disable-next-line -- the host shell sets HOME\nexport const home = () => process.env[\"HOME\"]\n",
    "/* oxlint-disable -- legacy module, rewrite later */\nexport const home = () => process.env[\"HOME\"]\n",
    "// eslint-disable-next-line -- quick debugging aid\nexport const debug = (message: string) => console.log(message)\n",
    "// @effect-diagnostics-next-line *:off -- the host shell sets HOME\nexport const home = () => process.env[\"HOME\"]\n",
    "// @effect-diagnostics *:off -- generated module\nexport const now = () => Date.now()\n"
  ])("rejects a blanket disable and a wildcard diagnostic switch %#", (sample) =>
    Effect.gen(function*() {
      const problems = yield* suppressionProblems(sample)
      assert.strictEqual(problems.length, 1, sample)
      assert.include(problems[0]?.message, "silences an Effect-native rule")
    }))

  it.effect.each([
    "export const quoted = /\"/\n// oxlint-disable-next-line effecttsgo/process-env -- the host shell sets HOME\nexport const home = () => process.env[\"HOME\"]\n",
    "const marker = /'/\n// oxlint-disable-next-line effecttsgo/global-fetch -- fixture client\nexport const load = () => fetch(\"https://example.invalid\")\n",
    "export const home = () => `${\n// oxlint-disable-next-line effecttsgo/process-env -- the host shell sets HOME\nprocess.env[\"HOME\"]}`\n"
  ])("sees a disable comment after a regex quote and inside a template %#", (sample) =>
    Effect.gen(function*() {
      const problems = yield* suppressionProblems(sample)
      assert.strictEqual(problems.length, 1, sample)
      assert.include(problems[0]?.message, "silences an Effect-native rule")
    }))

  it.effect("ignores the same words inside strings and prose", () =>
    Effect.gen(function*() {
      assert.deepStrictEqual(
        yield* suppressionProblems("export const sample = \"// oxlint-disable-next-line no-console\""),
        []
      )
      assert.deepStrictEqual(
        yield* suppressionProblems(
          "/** The language service calls this `@effect-diagnostics`. */\nexport const value = 1\n"
        ),
        []
      )
    }))

  it.effect("returns fresh line-numbered results when run again", () =>
    Effect.gen(function*() {
      const check = suppressionProblems("const value = 1\n// @ts-ignore\n// @ts-nocheck")
      const expected = [
        { line: 2, message: "@ts-ignore bypasses native checking" },
        { line: 3, message: "@ts-nocheck bypasses native checking" }
      ]
      assert.deepStrictEqual(yield* check, expected)
      assert.deepStrictEqual(yield* check, expected)
    }))
})
