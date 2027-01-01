import { NodeServices } from "@effect/platform-node"
import { assert, layer, vi } from "@effect/vitest"
import { Effect, FileSystem, String } from "effect"
import { baseText, hasSingleMeter, selectBase } from "../src/prompt.ts"

layer(NodeServices.layer)("Base composition", (it) => {
  it.effect("omits exactly one meter paragraph unless confirmed", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const reference = yield* fs.readFileString("docs/reference/latitude.md")
      const newline = String.includes(reference, "\r\n") ? "\r\n" : "\n"
      const paragraph =
        `The resource meter reports your context consumption, token usage, cost and elapsed time.${newline}${newline}`
      const windows = String.replaceAll(String.replaceAll(reference, "\r", ""), "\n", "\r\n")
      const omitted = baseText(reference, false)
      assert.isTrue(yield* hasSingleMeter(reference))
      assert.isTrue(yield* hasSingleMeter(windows))
      assert.isFalse(yield* hasSingleMeter(reference + paragraph))
      assert.isFalse(yield* Effect.flatMap(omitted, hasSingleMeter))
      assert.strictEqual(yield* baseText(reference, true), reference)
      assert.strictEqual(yield* omitted, String.replace(reference, paragraph, ""))
    }))

  it.effect("keeps even empty prompt overrides in precedence order", () =>
    Effect.gen(function*() {
      assert.strictEqual(yield* selectBase({ forceSystemPrompt: "", customPrompt: "other" }), "forced")
      assert.strictEqual(yield* selectBase({ customPrompt: "" }), "custom")
      assert.strictEqual(yield* selectBase({}), "latitude")
    }))

  it.effect("reads prompt options only at execution, including on reuse", () =>
    Effect.gen(function*() {
      const read = vi.fn<() => string | undefined>().mockReturnValueOnce("").mockReturnValue(undefined)
      const choice = selectBase({
        get forceSystemPrompt() {
          return read()
        }
      }, "default")
      assert.lengthOf(read.mock.calls, 0)
      assert.strictEqual(yield* choice, "forced")
      assert.strictEqual(yield* choice, "default")
    }))
})
