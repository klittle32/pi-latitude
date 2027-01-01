import { createSyntheticSourceInfo, type ExtensionFactory, parseArgs } from "@earendil-works/pi-coding-agent"
import { NodeServices } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { Array, Effect, FileSystem, Path, Record, String } from "effect"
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

// Exercise Pi's CLI parser and the same resource-loader inputs as main.js, without starting a CLI process.
// Close each disposable session before opening another, including its worker-local home overrides.
const recordControl = Effect.fnUntraced(function*({ promptFile, policy }: {
  readonly promptFile?: string | undefined
  readonly policy?: string | undefined
}) {
  const args = parseArgs([
    "--tools",
    "read,grep",
    "--append-system-prompt",
    firstAppend,
    "--append-system-prompt",
    secondAppend,
    ...(promptFile === undefined ? [] : ["--system-prompt", promptFile])
  ])
  assert.lengthOf(args.diagnostics, 0)
  const { cwd, prompt } = yield* openRecording({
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
    extensionFactories: [peer]
  })
  const request = yield* prompt(user)
  const { sections } = request
  // Keep provider text and paths out of assertion diffs. Only cwd varies across these fixtures.
  assert.isTrue(request.content === "", "unexpected opaque system content")
  assert.isTrue(request.user === user, "user input changed")
  assert.isTrue(request.provider === "faux" && request.model === "faux-1", "unexpected model")
  assert.isTrue(sections.cwd === `<cwd>\n${String.replaceAll(cwd, "\\", "/")}\n</cwd>`, "cwd changed")
  assert.isTrue(sections.inventory === `<inventory>\n${peerText}\n</inventory>`, "peer contribution changed")
  assert.isTrue(sections.addendum === `<addendum>\n${firstAppend}\n\n${secondAppend}\n</addendum>`, "addendum changed")
  const skills = sections.skills ?? ""
  assert.isTrue(String.includes(skills, "<name>inventory</name>"), "skill name missing")
  assert.isTrue(String.includes(skills, "<description>Inspect item codes</description>"), "skill description missing")
  assert.isTrue(String.includes(skills, `<location>${skillFile}</location>`), "skill location missing")
  assert.isTrue(
    String.includes(sections.model ?? "", "Faux Model (id: faux-1, provider: faux)"),
    "model section missing"
  )
  assert.deepStrictEqual(Array.map(request.tools, (tool) => tool.name), ["read", "grep"])
  return request
}, Effect.scoped)

const assertPreserved = (stock: Recording, other: Recording) => {
  assert.isTrue(declarationsEqual(stock.tools, other.tools), "ordered executable tool declarations changed")
  for (const key of ["addendum", "skills", "model", "inventory"]) {
    assert.isTrue(other.sections[key] === stock.sections[key], `${key} changed`)
  }
}

layer(NodeServices.layer)("Pi provider controls", (it) => {
  it.effect("--system-prompt replaces default prose, not tool declarations or unrelated sections", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const promptFile = path.resolve("docs/reference/latitude.md")
      const reference = yield* fs.readFileString(promptFile)
      const policy = yield* fs.readFileString("docs/reference/context-management.md")
      const stock = yield* recordControl({})
      const custom = yield* recordControl({ promptFile })
      const manual = yield* recordControl({ promptFile, policy })

      const shared = ["addendum", "project_context", "skills", "model", "cwd", "inventory"]
      assert.deepStrictEqual(Record.keys(stock.sections), ["preamble", "tools", "rules", "docs", ...shared])
      assert.isTrue(String.startsWith(stock.sections.preamble ?? "", "You are a coding assistant running inside pi"))
      assert.isTrue(String.includes(stock.sections.tools ?? "", "- read: Read file contents"))
      assert.isTrue(String.includes(stock.sections.rules ?? "", "Be concise in your responses"))
      assert.isTrue(String.includes(stock.sections.docs ?? "", "Pi documentation"))
      for (const arm of [custom, manual]) {
        assert.deepStrictEqual(Record.keys(arm.sections), ["preamble", ...shared])
        assert.isTrue(arm.sections.preamble === reference, "CLI preamble differs from file bytes")
        assertPreserved(stock, arm)
      }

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
})
