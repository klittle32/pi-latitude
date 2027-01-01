import type { ExtensionFactory } from "@earendil-works/pi-coding-agent"
import { NodePath, NodeServices } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { Array, Context, Effect, Equal, FileSystem, Layer, MutableRef, Option, String, Struct } from "effect"
import { makeLatitude } from "../src/index.ts"
import { Assets, type StartupError } from "../src/runtime.ts"
import { declarationsEqual, openRecording } from "./recording.ts"

const reference = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const prompt = yield* fs.readFileString("docs/reference/latitude.md")
  const policy = yield* fs.readFileString("docs/reference/context-management.md")
  return { prompt, policy }
})

const mockAssets = Effect.fn("mockAssets")(function*(files: Partial<Assets["Service"]>) {
  const missing = FileSystem.makeNoop({})
  const fs = FileSystem.layerNoop({
    readFileString: (path) =>
      Option.match(
        Option.fromUndefinedOr(String.endsWith(path, "latitude.md") ? files.prompt : files.policy),
        { onNone: () => missing.readFileString(path), onSome: Effect.succeed }
      )
  })
  return Assets.layer.pipe(Layer.provide(Layer.merge(NodePath.layer, fs)))
})

const windows = Effect.fnUntraced(function*(text: string) {
  return String.replaceAll(String.replaceAll(text, "\r", ""), "\n", "\r\n") + " \t\r\n"
})

const meterOnly = "The resource meter reports synthetic usage.\r\n\r\n"
const headingOnly = "# Freehand context management\r\n\r\n  \t"

const record = Effect.fnUntraced(
  function*(extensions: ReadonlyArray<ExtensionFactory>, expectedStartupError?: string) {
    // An empty customPrompt can render stock prose, so observe Pi's options as well.
    const unchanged = MutableRef.make(false)
    const observe: ExtensionFactory = (pi) => {
      pi.on("before_agent_start", ({ systemPromptOptions: options }) => {
        MutableRef.set(unchanged, options.customPrompt === undefined && options.forceSystemPrompt === undefined)
      })
    }
    const { cwd, prompt } = yield* openRecording({
      extensionFactories: [...extensions, observe],
      expectedStartupError
    })
    const request = yield* prompt("Synthetic input")
    assert.isTrue(MutableRef.get(unchanged), "stock prompt options changed")
    assert.isTrue(request.sections.cwd === `<cwd>\n${String.replaceAll(cwd, "\\", "/")}\n</cwd>`)
    return request
  },
  Effect.scoped
)

layer(NodeServices.layer)("Latitude asset validation", (it) => {
  it.effect("preserves valid CRLF assets including terminal whitespace", () =>
    Effect.gen(function*() {
      const files = yield* reference
      const prompt = yield* windows(files.prompt)
      const policy = yield* windows(files.policy)
      const layer = yield* mockAssets({ prompt, policy })
      const assets = Context.get(yield* Layer.build(layer), Assets)
      assert.isTrue(assets.prompt === prompt && assets.policy === policy)
    }))

  it.effect("rejects blank meter-free text, missing or duplicate meters, and incomplete policy bodies", () =>
    Effect.gen(function*() {
      const { prompt, policy } = yield* reference
      const invalidPrompts = ["", " \n", meterOnly, `${meterOnly} \t\r\n`, "No meter", meterOnly + prompt]
      yield* Effect.forEach(invalidPrompts, (damaged) => Effect.gen(function*() {
        const error = yield* Effect.flip(Layer.build(yield* mockAssets({ prompt: damaged, policy })))
        assert.strictEqual(error.asset, "latitude.md")
      }), { discard: true })
      const invalidPolicies = [
        headingOnly,
        "# Freehand context management\n\nTruncated.",
        String.replace(policy, /^\| 65–75% .*$/m, ""),
        String.replace(policy, /^\| 65–75% .*$/m, "| 65–75% |   |"),
        String.replace(policy, /^5\. .*$/m, ""),
        String.replace(String.trimEnd(policy), /[^\n]+$/, "")
      ]
      yield* Effect.forEach(invalidPolicies, (damaged) => Effect.gen(function*() {
        const error = yield* Effect.flip(Layer.build(yield* mockAssets({ prompt, policy: damaged })))
        assert.strictEqual(error.asset, "context-management.md")
      }), { discard: true })
    }))

  it.effect("reports one sanitized startup failure and leaves stock requests intact for either asset", () =>
    Effect.gen(function*() {
      const { prompt, policy } = yield* reference
      const stock = yield* record([])
      const failures: ReadonlyArray<readonly [StartupError["asset"], Partial<Assets["Service"]>]> = [
        ["latitude.md", { policy }],
        ["latitude.md", { prompt: meterOnly, policy }],
        ["context-management.md", { prompt }],
        ["context-management.md", { prompt, policy: headingOnly }]
      ]
      yield* Effect.forEach(failures, ([asset, files]) => Effect.gen(function*() {
        const broken = yield* mockAssets(files)
        const error = yield* Effect.flip(Layer.build(broken))
        const expected = `Latitude disabled: cannot load ${asset}. Reinstall Latitude and reload Pi.`
        assert.strictEqual(error._tag, "StartupError")
        assert.strictEqual(error.asset, asset)
        assert.isTrue(error.message === expected)
        assert.sameMembers(Struct.keys(error), ["_tag", "asset"])
        assert.isTrue(error.cause === undefined)
        const actual = yield* record([yield* makeLatitude(broken)], expected)
        assert.isTrue(actual.user === stock.user && actual.content === stock.content)
        assert.isTrue(actual.provider === stock.provider && actual.model === stock.model)
        assert.isTrue(yield* declarationsEqual(actual.tools, stock.tools))
        const keys = Struct.keys(stock.sections)
        assert.isTrue(Equal.equals(Struct.keys(actual.sections), keys))
        assert.isTrue(Array.every(keys, (key) => key === "cwd" || actual.sections[key] === stock.sections[key]))
      }), { discard: true })
    }))
})
