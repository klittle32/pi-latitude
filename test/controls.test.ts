import { createSyntheticSourceInfo, type ExtensionFactory, parseArgs } from "@earendil-works/pi-coding-agent"
import { NodeServices } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { Array, Effect, Equal, FileSystem, MutableRef, Path, Record, String } from "effect"
import latitude from "../src/index.ts"
import { declarationsEqual, openRecording, type Recording } from "./recording.ts"

const user = "Inspect the synthetic inventory."
const instructions = "Keep item codes verbatim.  \r\nDo not change the inventory.\n"
const skillFile = "/fixture/skills/inventory/SKILL.md"
const firstAppend = "Report counts.  "
const secondAppend = "List missing items.\n"
const peerText = "Use shelf order.\n"

// An unrelated contribution, not a simulation of Freehand capability.
const peer: ExtensionFactory = (pi) => {
  pi.on("before_agent_start", (event) => {
    event.systemPromptOptions.sections.inventory = peerText
  })
}

// Compare ordered provider sections, not flattened XML. Only the verified disposable cwd differs:
// leave wrappers, whitespace, other paths and the unwrapped preamble byte-for-byte intact.
const sameRequest = Effect.fn("sameRequest")(function*(left: Recording, right: Recording) {
  const keys = Record.keys(left.sections)
  return left.content === right.content && left.user === right.user && left.model === right.model &&
    left.provider === right.provider && (yield* declarationsEqual(left.tools, right.tools)) &&
    Equal.equals(keys, Record.keys(right.sections)) &&
    Array.every(keys, (key) => key === "cwd" || left.sections[key] === right.sections[key])
})

// Exercise Pi's CLI parser and the same resource-loader inputs as main.js, without starting a CLI process.
// Close each disposable session before opening another, including its worker-local home overrides.
const recordControl = Effect.fnUntraced(function*(input: {
  readonly cliPrompt?: string | undefined
  readonly policy?: string | undefined
  readonly projectPrompt?: string | undefined
  readonly extensions?: ReadonlyArray<ExtensionFactory> | undefined
  readonly repeat?: boolean | undefined
}) {
  const { cliPrompt, policy, projectPrompt, extensions = [peer], repeat = false } = input
  const args = parseArgs([
    "--tools",
    "read,grep",
    "--append-system-prompt",
    firstAppend,
    "--append-system-prompt",
    secondAppend,
    ...(cliPrompt === undefined ? [] : ["--system-prompt", cliPrompt])
  ])
  assert.lengthOf(args.diagnostics, 0)
  const { cwd, prompt, reload } = yield* openRecording({
    systemPrompt: args.systemPrompt,
    appendSystemPrompt: args.appendSystemPrompt,
    tools: args.tools ?? [],
    agentsFiles: [
      { path: "/fixture/AGENTS.md", content: instructions },
      ...(policy === undefined ? [] : [{ path: "/fixture/project/AGENTS.md", content: policy }])
    ],
    skills: [{
      name: "inventory",
      description: "Inspect item codes",
      filePath: skillFile,
      baseDir: "/fixture/skills/inventory",
      sourceInfo: createSyntheticSourceInfo(skillFile, { source: "sdk" }),
      disableModelInvocation: false
    }],
    extensionFactories: extensions
  })
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const file = path.join(cwd, ".pi", "SYSTEM.md")
  if (projectPrompt !== undefined) {
    yield* fs.makeDirectory(path.dirname(file), { recursive: true })
    yield* fs.writeFileString(file, projectPrompt)
    yield* reload
  }
  const request = yield* prompt(user)
  const { sections } = request
  // Keep provider text and paths out of assertion diffs. Only cwd varies across these fixtures.
  assert.isTrue(request.content === "", "unexpected opaque system content")
  assert.isTrue(request.user === user, "user input changed")
  assert.isTrue(request.provider === "faux" && request.model === "faux-1", "unexpected model")
  assert.isTrue(sections.cwd === `<cwd>\n${String.replaceAll(cwd, "\\", "/")}\n</cwd>`, "cwd changed")
  assert.isTrue(sections.inventory === `<inventory>\n${peerText}\n</inventory>`, "peer contribution changed")
  assert.isTrue(
    sections.addendum === `<addendum>\n${firstAppend}\n\n${secondAppend}\n</addendum>`,
    "addendum changed"
  )
  const skills = sections.skills ?? ""
  assert.isTrue(String.includes(skills, "<name>inventory</name>"), "skill name missing")
  assert.isTrue(String.includes(skills, "<description>Inspect item codes</description>"), "skill description missing")
  assert.isTrue(String.includes(skills, `<location>${skillFile}</location>`), "skill location missing")
  assert.isTrue(
    String.includes(sections.model ?? "", "Faux Model (id: faux-1, provider: faux)"),
    "model section missing"
  )
  assert.deepStrictEqual(Array.map(request.tools, (tool) => tool.name), ["read", "grep"])
  if (repeat) {
    const next = yield* prompt(user)
    assert.isTrue((yield* sameRequest(request, next)) && next.sections.cwd === sections.cwd, "second turn drifted")
  }
  if (projectPrompt !== undefined) {
    assert.isTrue((yield* fs.readFileString(file)) === projectPrompt, "project prompt file changed")
  }
  return request
}, Effect.scoped)

const assertPreserved = Effect.fn("assertPreserved")(function*(stock: Recording, other: Recording) {
  assert.isTrue(yield* declarationsEqual(stock.tools, other.tools), "ordered executable tool declarations changed")
  yield* Effect.forEach(["addendum", "skills", "model", "inventory"], (key) => Effect.sync(() => {
    assert.isTrue(other.sections[key] === stock.sections[key], `${key} changed`)
  }), { discard: true })
})

layer(NodeServices.layer)("Pi provider controls", (it) => {
  it.effect("--system-prompt replaces default prose, not tool declarations or unrelated sections", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const promptFile = path.resolve("docs/reference/latitude.md")
      const reference = yield* fs.readFileString(promptFile)
      const policy = yield* fs.readFileString("docs/reference/context-management.md")
      const stock = yield* recordControl({})
      const custom = yield* recordControl({ cliPrompt: promptFile })
      const manual = yield* recordControl({ cliPrompt: promptFile, policy })

      const shared = ["addendum", "project_context", "skills", "model", "cwd", "inventory"]
      assert.deepStrictEqual(Record.keys(stock.sections), ["preamble", "tools", "rules", "docs", ...shared])
      assert.isTrue(String.startsWith(stock.sections.preamble ?? "", "You are a coding assistant running inside pi"))
      assert.isTrue(String.includes(stock.sections.tools ?? "", "- read: Read file contents"))
      assert.isTrue(String.includes(stock.sections.rules ?? "", "Be concise in your responses"))
      assert.isTrue(String.includes(stock.sections.docs ?? "", "Pi documentation"))
      yield* Effect.forEach([custom, manual], (arm) => Effect.gen(function*() {
        assert.deepStrictEqual(Record.keys(arm.sections), ["preamble", ...shared])
        assert.isTrue(arm.sections.preamble === reference, "CLI preamble differs from file bytes")
        yield* assertPreserved(stock, arm)
      }), { discard: true })

      const project = `<project_instructions path="/fixture/AGENTS.md">\n${instructions}\n</project_instructions>`
      const policyFile = `<project_instructions path="/fixture/project/AGENTS.md">\n${policy}\n</project_instructions>`
      const header = "<project_context>\nProject-specific instructions and guidelines:\n\n"
      assert.isTrue(
        stock.sections.project_context === `${header}${project}\n</project_context>`,
        "stock context changed"
      )
      assert.isTrue(custom.sections.project_context === stock.sections.project_context, "CLI changed project context")
      assert.isTrue(
        manual.sections.project_context === `${header}${project}\n\n${policyFile}\n</project_context>`,
        "manual project or policy changed"
      )
    }))

  it.effect("matches the independent meter-free CLI control across both peer orders and repeated turns", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const reference = yield* fs.readFileString("docs/reference/latitude.md")
      const meter = "The resource meter reports your context consumption, token usage, cost and elapsed time."
      const separator = String.includes(reference, "\r\n\r\n") ? "\r\n\r\n" : "\n\n"
      const paragraphs = String.split(reference, separator)
      const kept = Array.filter(paragraphs, (paragraph) => paragraph !== meter)
      assert.strictEqual(kept.length, paragraphs.length - 1)
      const expected = Array.join(kept, separator)
      const cli = yield* recordControl({ cliPrompt: expected })
      assert.isTrue(cli.sections.preamble === expected, "meter-free CLI control changed")
      yield* Effect.forEach([[peer, latitude], [latitude, peer]], (extensions) => Effect.gen(function*() {
        const companion = yield* recordControl({ extensions, repeat: true })
        assert.isTrue(companion.sections.preamble === expected, "meter-free preamble differs")
        assert.isTrue(yield* sameRequest(cli, companion), "companion differs from CLI control")
      }), { discard: true })
    }))

  it.effect("rejects a dropped peer section or tool even when the preamble matches", () =>
    Effect.gen(function*() {
      const control = yield* recordControl({})
      assert.isTrue(yield* sameRequest(control, control))
      assert.isFalse(
        yield* sameRequest(control, { ...control, sections: Record.remove(control.sections, "inventory") })
      )
      assert.isFalse(yield* sameRequest(control, { ...control, tools: Array.drop(control.tools, 1) }))
    }))

  it.effect("preserves explicit CLI text and trusted project SYSTEM.md, including an empty file", () =>
    Effect.gen(function*() {
      const cliPrompt = "Use item numbers.  \r\n"
      const projectText = "Inspect the west shelf first.  \r\n"
      yield* Effect.forEach(
        [{ cliPrompt }, { projectPrompt: projectText }, { projectPrompt: "" }],
        (input) => Effect.gen(function*() {
          const control = yield* recordControl(input)
          const companion = yield* recordControl({ ...input, extensions: [latitude, peer] })
          // Pi renders stock prose for an empty customPrompt, but Latitude must still leave it alone.
          const explicit = input.cliPrompt ?? input.projectPrompt
          if (explicit === "") assert.isTrue(control.sections.tools !== undefined, "expected stock prose")
          else assert.isTrue(control.sections.preamble === explicit, "explicit control not loaded")
          assert.isTrue(yield* sameRequest(control, companion), "explicit prompt or unrelated input changed")
        }),
        { discard: true }
      )
    }))

  it.effect("respects an earlier extension's opaque forced prompt, even when empty", () =>
    Effect.gen(function*() {
      const baseline = yield* recordControl({})
      yield* Effect.forEach(["Use the previous inventory.  \n", ""], (systemPrompt) => Effect.gen(function*() {
        const force: ExtensionFactory = (pi) => {
          pi.on("before_agent_start", () => ({ systemPrompt }))
        }
        // A forced prompt masks any change to the underlying customPrompt at the provider.
        const untouched = MutableRef.make(false)
        const observe: ExtensionFactory = (pi) => {
          pi.on("before_agent_start", ({ systemPromptOptions: options }) => {
            MutableRef.set(untouched, options.customPrompt === undefined && options.forceSystemPrompt === systemPrompt)
          })
        }
        const fixture = yield* openRecording({ extensionFactories: [peer, force, latitude, observe] })
        const request = yield* fixture.prompt(user)
        assert.isTrue(MutableRef.get(untouched), "changed prompt options beneath force")
        assert.isTrue(request.content === systemPrompt, "forced content changed")
        assert.strictEqual(Record.size(request.sections), 0)
        assert.isTrue(yield* declarationsEqual(baseline.tools, request.tools), "forced tools changed")
      }), { discard: true })
    }))
})
