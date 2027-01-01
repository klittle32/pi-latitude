import { type ExtensionFactory, parseArgs } from "@earendil-works/pi-coding-agent"
import { NodeServices } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { Array, Effect, Equal, FileSystem, Path, Record, String } from "effect"
import latitude from "../src/index.ts"
import { declarationsEqual, openRecording, type Recording } from "./recording.ts"

const diagnostic = "Invalid --latitude-profile. Use latitude or default, or --latitude-off."
const modes: ReadonlyArray<"print" | "tui"> = ["print", "tui"]
const peer: ExtensionFactory = (pi) => {
  pi.on("before_agent_start", ({ systemPromptOptions }, ctx) => {
    systemPromptOptions.sections.shelf = `Preserve shelf order.  \r\nMode: ${ctx.mode}`
  })
}

// Omit argv for stock Pi with the same peers. An empty argv loads Latitude without flags.
const record = Effect.fnUntraced(
  function*(mode: "print" | "tui", argv?: ReadonlyArray<string>, invalid: boolean = false) {
    const path = yield* Path.Path
    const args = parseArgs([...argv ?? []])
    assert.lengthOf(args.diagnostics, 0)
    const { session, prompt, cwd, agentDir } = yield* openRecording({
      mode,
      flags: Array.fromIterable(args.unknownFlags),
      expectedStartupError: invalid ? diagnostic : undefined,
      additionalExtensionPaths: [path.resolve("node_modules/pi-freehand-memory/src/index.ts")],
      extensionFactories: argv === undefined ? [peer] : [peer, latitude],
      agentsFiles: [{ path: "/fixture/AGENTS.md", content: "Preserve item numbers.\n" }],
      appendSystemPrompt: ["Report counts.  "]
    })
    const flags = session.extensionRunner.getFlags()
    if (argv !== undefined) {
      assert.strictEqual(flags.get("latitude-off")?.type, "boolean")
      assert.strictEqual(flags.get("latitude-profile")?.type, "string")
      assert.isUndefined(flags.get("latitude-profile")?.default)
      const bound = session.extensionRunner.getFlagValues()
      yield* Effect.forEach(args.unknownFlags, ([name, value]) => Effect.sync(() => {
        assert.strictEqual(bound.get(name), value)
      }), { discard: true })
    }
    const request = yield* prompt("Count items.")
    const { sections } = request
    assert.isTrue(
      sections.shelf === `<shelf>\nPreserve shelf order.  \r\nMode: ${mode}\n</shelf>`,
      "mode or peer changed"
    )
    assert.isTrue(sections.cwd === `<cwd>\n${String.replaceAll(cwd, "\\", "/")}\n</cwd>`, "unexpected cwd")
    const transcript = path.join(agentDir, `pi-freehand-memory-${session.sessionId}`, "transcript.json")
    const freehand = sections.freehand ?? ""
    assert.isTrue(String.includes(freehand, transcript), "Freehand not active")
    const normalized: Recording = {
      ...request,
      sections: { ...Record.remove(sections, "cwd"), freehand: String.replace(freehand, transcript, "<transcript>") }
    }
    return normalized
  },
  Effect.scoped
)

const assertSame = Effect.fn("assertSame")(function*(control: Recording, actual: Recording) {
  assert.isTrue(Equal.equals(Record.toEntries(control.sections), Record.toEntries(actual.sections)), "sections changed")
  assert.isTrue(control.content === actual.content && control.user === actual.user, "opaque content or user changed")
  assert.isTrue(control.provider === actual.provider && control.model === actual.model, "model changed")
  assert.isTrue(yield* declarationsEqual(control.tools, actual.tools), "tool declarations changed")
})

layer(NodeServices.layer)("Latitude CLI flags", (it) => {
  it.effect.each(modes)(
    "%s: off and off over invalid match Pi with Freehand and the same peer",
    (mode) =>
      Effect.gen(function*() {
        const stock = yield* record(mode)
        yield* assertSame(stock, yield* record(mode, ["--latitude-off"]))
        yield* assertSame(stock, yield* record(mode, ["--latitude-off", "--latitude-profile=other"]))
      })
  )

  it.effect.each(modes)(
    "%s: invalid or empty profile reports exactly once at startup and leaves Pi usable",
    (mode) =>
      Effect.gen(function*() {
        const stock = yield* record(mode)
        yield* assertSame(stock, yield* record(mode, ["--latitude-profile", "other"], true))
        yield* assertSame(stock, yield* record(mode, ["--latitude-profile="], true))
      })
  )

  it.effect.each(modes)(
    "%s: default adds only policy; explicit latitude selects the reference base",
    (mode) =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const policy = yield* fs.readFileString("docs/reference/context-management.md")
        const reference = yield* fs.readFileString("docs/reference/latitude.md")
        const wrapped = `<latitude_policy>\n${policy}\n</latitude_policy>`
        const stock = yield* record(mode)
        const standard = yield* record(mode, ["--latitude-profile", "default"])
        assert.isTrue(standard.sections.latitude_policy === wrapped, "default missing active policy")
        yield* assertSame(stock, { ...standard, sections: Record.remove(standard.sections, "latitude_policy") })
        const explicit = yield* record(mode, ["--latitude-profile=latitude"])
        assert.isTrue(explicit.sections.preamble === reference, "explicit latitude preamble differs")
        assert.isTrue(explicit.sections.latitude_policy === wrapped, "latitude missing active policy")
        yield* assertSame(explicit, yield* record(mode, []))
      })
  )
})
