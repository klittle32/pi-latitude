import { getCurrentSystemMessage, type SystemMessage } from "@earendil-works/pi-ai"
import { assert, layer } from "@effect/vitest"
import { Effect, Layer, Option, Schema, String } from "effect"
import { buildFreehandPromptSection } from "pi-freehand-memory/src/prompt.ts"
import { Assets } from "../src/assets.ts"
import { capability, pending, project, Run } from "../src/projection.ts"

const prompt = "The resource meter reports usage.\n\nOwned base."
const policy = "# Synthetic policy\n\nKeep notes.\n"
const mirror = Effect.fn("fixture.mirror")((path: string) =>
  Effect.sync(() => `<freehand>\n${buildFreehandPromptSection(path)}\n</freehand>`)
)

layer(Layer.succeed(Assets, { prompt, policy }))("Request projection", (it) => {
  it.effect("checks the complete peer signal and both session path formats", () =>
    Effect.gen(function*() {
      const durable = yield* mirror("C:\\fixture\\.freehand\\one\\transcript.json")
      const temporary = yield* mirror("/fixture/pi-freehand-memory-one/transcript.json")
      assert.strictEqual(yield* capability(durable, "one"), "active")
      assert.strictEqual(yield* capability(temporary, "one"), "active")
      assert.strictEqual(yield* capability(temporary, "two"), "unknown")
      assert.strictEqual(yield* capability(durable, ""), "unknown")
      assert.strictEqual(yield* capability(String.replace(durable, "Automatic", "automatic"), "one"), "unknown")
      assert.strictEqual(yield* capability(null, "one"), "inactive")
      assert.strictEqual(yield* capability(undefined, "one"), "inactive")
    }))

  it.effect("upgrades only the latest preamble and injects at a later null without losing tool deltas", () =>
    Effect.gen(function*() {
      const freehand = yield* mirror("/fixture/one/transcript.json")
      const first: SystemMessage = {
        role: "system",
        timestamp: 1,
        content: "Keep.",
        sections: { preamble: "Earlier", latitude_policy: "Earlier" }
      }
      const base: SystemMessage = {
        role: "system",
        timestamp: 2,
        content: "",
        sections: { preamble: "Owned base.", freehand },
        toolsAdded: [{ name: "read", description: "Read.", parameters: {} }]
      }
      const delta: SystemMessage = {
        role: "system",
        timestamp: 3,
        content: "",
        sections: { latitude_policy: null, other: "Keep." },
        toolsRemoved: [{ name: "read" }]
      }
      const input = [first, base, delta]
      const { status, result } = yield* project(input, "one", "latitude")
      assert.deepStrictEqual(status, { base: "latitude", memory: "active", policy: "inject" })
      const { messages } = yield* Effect.fromOption(result)
      const [earlier, upgraded, injected] = messages
      assert.isTrue(earlier === first)
      assert.isTrue(upgraded?.role === "system" && upgraded.toolsAdded === base.toolsAdded)
      assert.isTrue(injected?.role === "system" && injected.toolsRemoved === delta.toolsRemoved)
      const sections = getCurrentSystemMessage(messages)?.sections
      assert.isTrue(sections?.preamble === prompt && sections.other === "Keep.")
      assert.isTrue(sections?.latitude_policy === `<latitude_policy>\n${policy}\n</latitude_policy>`)
      assert.isTrue(base.sections?.preamble === "Owned base." && delta.sections?.latitude_policy === null)
    }))

  it.effect("skips stale or removed signals and never infers ownership from a previous request", () =>
    Effect.gen(function*() {
      assert.deepStrictEqual(yield* Schema.decodeUnknownEffect(Run)({ ...pending, peer: "unrelated" }), pending)
      const freehand = yield* mirror("/fixture/one/transcript.json")
      const first: SystemMessage = {
        role: "system",
        timestamp: 1,
        content: "",
        sections: { preamble: "Owned base.", freehand }
      }
      const stale = yield* project([first], "two", "latitude")
      assert.deepStrictEqual(stale.status, { base: "latitude", memory: "unknown", policy: "skipped" })
      assert.isTrue(Option.isNone(stale.result))
      const removed = yield* project([first, { ...first, sections: { freehand: null } }], "one", "latitude")
      assert.deepStrictEqual(removed.status, { base: "latitude", memory: "inactive", policy: "skipped" })
      assert.isTrue(Option.isNone(removed.result))
      const override = yield* project([first, { ...first, sections: { preamble: "Peer" } }], "one", "latitude")
      assert.deepStrictEqual(override.status, { base: "custom", memory: "active", policy: "skipped" })
      assert.isTrue(Option.isNone(override.result))
    }))
})
