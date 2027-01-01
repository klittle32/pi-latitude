import { NodeServices } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { Effect, FileSystem, String as Str } from "effect"
import { baseText, hasSingleMeter, selectBase } from "../src/prompt.ts"

layer(NodeServices.layer)("Base composition", (it) => {
  it.effect("omits exactly one meter paragraph unless confirmed", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const reference = yield* fs.readFileString("docs/reference/latitude.md")
      const newline = Str.includes(reference, "\r\n") ? "\r\n" : "\n"
      const paragraph =
        `The resource meter reports your context consumption, token usage, cost and elapsed time.${newline}${newline}`
      assert.isTrue(hasSingleMeter(reference))
      assert.isTrue(hasSingleMeter(Str.replaceAll(Str.replaceAll(reference, "\r", ""), "\n", "\r\n")))
      assert.isFalse(hasSingleMeter(reference + paragraph))
      assert.isFalse(hasSingleMeter(baseText(reference, false)))
      assert.strictEqual(baseText(reference, true), reference)
      assert.strictEqual(baseText(reference, false), Str.replace(reference, paragraph, ""))
    }))

  it("keeps even empty prompt overrides in precedence order", () => {
    assert.strictEqual(selectBase({ forceSystemPrompt: "", customPrompt: "other" }), "forced")
    assert.strictEqual(selectBase({ customPrompt: "" }), "custom")
    assert.strictEqual(selectBase({}), "latitude")
  })
})
