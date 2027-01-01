import { getCurrentSystemMessage } from "@earendil-works/pi-ai"
import {
  createReadTool,
  createSyntheticSourceInfo,
  parseArgs,
  type SessionEntry
} from "@earendil-works/pi-coding-agent"
import { NodeServices } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { Array, Effect, Equal, FileSystem, Path, Record, String } from "effect"
import { declarationsEqual, openRecording } from "./recording.ts"

const instructions =
  "Keep part numbers verbatim.  \r\nExample text: <freehand> `[freehand]` resource meter </freehand>\n"
const addendum = "Report in order.  "
const peer = "Keep leading zeros.  \n"
const skillFile = "/fixture/skills/parts/SKILL.md"
const meter = "The resource meter reports your context consumption, token usage, cost and elapsed time.\n\n"

// Even a plausible current session path and meter prefix do not establish capability.
const sparse = `Automatic context compaction is disabled. You own your context window.
Your live conversation transcript is mirrored at: /fixture/pi-freehand-memory-<session>/transcript.json
- A \`[freehand]\` resource meter is appended to tool outputs only when enabled; currently disabled.`

type Arm = "manual" | "Latitude first" | "Freehand first" | "absent" | "unknown" | "stale"

// Match the CLI parser + resource loader control. The manual arm alone puts the policy
// in a separate AGENTS file. All inputs and both extensions are local, with no session file.
const openArm = Effect.fnUntraced(function*(arm: Arm, options: {
  readonly off?: boolean
  readonly resume?: ReadonlyArray<SessionEntry>
  readonly existing?: "duplicate" | "conflict"
} = {}) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const promptFile = path.resolve("docs/reference/latitude.md")
  const reference = yield* fs.readFileString(promptFile)
  const safe = String.replace(reference, meter, "")
  assert.isTrue(safe !== reference)
  const policy = yield* fs.readFileString("docs/reference/context-management.md")
  const latitude = path.resolve("src/index.ts")
  const freehand = path.resolve("node_modules/pi-freehand-memory/src/index.ts")
  const paths = {
    manual: [freehand],
    "Latitude first": [latitude, freehand],
    "Freehand first": [freehand, latitude],
    absent: [latitude],
    unknown: [latitude],
    stale: [latitude, freehand]
  }[arm]
  const manual = arm === "manual"
  const args = parseArgs(["--append-system-prompt", addendum, ...(manual ? ["--system-prompt", promptFile] : [])])
  assert.lengthOf(args.diagnostics, 0)
  const existing = options.existing === "duplicate" ?
    String.replaceAll(policy, "\n", "  \r\n") :
    options.existing === "conflict"
    ? "# Freehand context management\n\nKeep everything.\n"
    : ""
  const agentsFiles = [
    { path: "/fixture/AGENTS.md", content: instructions },
    ...(manual || existing !== "" ? [{ path: "/fixture/project/AGENTS.md", content: manual ? policy : existing }] : [])
  ]
  const project = Array.map(
    agentsFiles,
    (file) => `<project_instructions path="${file.path}">\n${file.content}\n</project_instructions>`
  )
  const context = `<project_context>\nProject-specific instructions and guidelines:\n\n${
    Array.join(project, "\n\n")
  }\n</project_context>`
  const fixture = yield* openRecording({
    systemPrompt: args.systemPrompt,
    appendSystemPrompt: args.appendSystemPrompt,
    agentsFiles,
    skills: [{
      name: "parts",
      description: "Inspect parts",
      baseDir: "/fixture/skills/parts",
      filePath: skillFile,
      sourceInfo: createSyntheticSourceInfo(skillFile, { source: "sdk" }),
      disableModelInvocation: false
    }],
    additionalExtensionPaths: paths,
    flags: options.off === true ? [["freehand-off", true]] : [],
    resumeEntries: options.resume,
    sessionStartEvent: options.resume === undefined ? undefined : { type: "session_start", reason: "resume" },
    extensionFactories: [(pi) => {
      pi.on("before_agent_start", ({ systemPromptOptions: { sections } }, ctx) => {
        sections.parts = peer
        const id = ctx.sessionManager.getSessionId()
        if (arm === "unknown") sections.freehand = String.replace(sparse, "<session>", id)
        if (arm === "stale" && sections.freehand !== undefined) {
          sections.freehand = String.replace(sections.freehand, id, "previous-session")
        }
      })
    }]
  })
  const { cwd, agentDir, session } = fixture
  if (options.resume !== undefined) {
    assert.isTrue(
      options.resume.length > 0 && Equal.equals(session.sessionManager.getEntries(), options.resume),
      "history not restored"
    )
  }
  const transcript = path.join(agentDir, `pi-freehand-memory-${session.sessionId}`, "transcript.json")
  const turn = Effect.fnUntraced(function*(user: string, active: boolean, tools?: Array<string>) {
    if (tools !== undefined) session.setActiveToolsByName(tools)
    const loaded = Array.take(session.extensionRunner.getExtensionPaths(), paths.length)
    assert.isTrue(Equal.equals(loaded, paths), "unexpected extension order")
    const request = yield* fixture.prompt(user)
    const { sections } = request
    assert.isTrue(request.user === user && request.content === "", "user input or opaque content changed")
    assert.isTrue(request.provider === "faux" && request.model === "faux-1")
    assert.isTrue(sections.project_context === context, "project instructions changed")
    assert.isTrue(sections.addendum === `<addendum>\n${addendum}\n</addendum>`)
    assert.isTrue(sections.parts === `<parts>\n${peer}\n</parts>`)
    assert.isTrue(String.includes(sections.skills ?? "", skillFile))
    assert.isTrue(sections.cwd === `<cwd>\n${String.replaceAll(cwd, "\\", "/")}\n</cwd>`)
    assert.isTrue(sections.preamble === (active ? reference : safe), "provider preamble mismatch")
    const inject = active && !manual && existing === ""
    assert.isTrue(
      sections.latitude_policy === (inject ? `<latitude_policy>\n${policy}\n</latitude_policy>` : undefined),
      "policy mismatch"
    )
    if (active) assert.isTrue(String.includes(sections.freehand ?? "", transcript), "missing current peer path")
    else if (arm === "unknown") {
      assert.isTrue(
        sections.freehand === `<freehand>\n${String.replace(sparse, "<session>", session.sessionId)}\n</freehand>`
      )
    } else if (arm === "stale") {
      assert.isTrue(
        String.includes(sections.freehand ?? "", String.replace(transcript, session.sessionId, "previous-session"))
      )
    } else assert.isTrue(sections.freehand === undefined, "stale peer contribution")

    const durable = getCurrentSystemMessage(session.sessionManager.buildSessionContext().messages)
    assert.isTrue(durable?.sections?.preamble === (manual ? reference : safe), "durable preamble mismatch")
    assert.isTrue(durable?.sections?.latitude_policy === undefined, "request policy leaked into history")
    assert.isTrue(yield* declarationsEqual(request.tools, durable?.toolsAdded ?? []))
    assert.deepStrictEqual(Array.map(request.tools, (tool) => tool.name), tools ?? ["read", "grep"])
    assert.isTrue(session.sessionFile === undefined)
    assert.isTrue(
      Array.every(
        session.sessionManager.getEntries(),
        (entry) => entry.type === "message" || entry.type === "model_change" || entry.type === "thinking_level_change"
      )
    )
    assert.lengthOf(yield* fs.readDirectory(cwd), 0)

    // Compare every remaining ordered section, replacing only the exact dynamic path.
    // The cwd, policy wrapper and project file bytes were checked separately above.
    const shared = Record.toEntries({
      ...Record.remove(sections, "latitude_policy"),
      cwd: "<cwd>",
      project_context: instructions,
      freehand: String.replace(sections.freehand ?? "", transcript, "<transcript>")
    })
    return { shared, tools: request.tools }
  })
  return { ...fixture, turn, transcript }
})

layer(NodeServices.layer)("Latitude and real Freehand", (it) => {
  it.effect("a request-only preamble override does not change the turn's selected base", () =>
    Effect.gen(function*() {
      const { session, prompt, inPiHome } = yield* openArm("Latitude first")
      const original = yield* prompt("Check per-request ownership.")
      assert.isString(original.sections.latitude_policy)
      const history = session.sessionManager.buildSessionContext().messages
      const override = Array.map(
        history,
        (message) =>
          message.role === "system" && message.sections?.preamble !== undefined ?
            { ...message, sections: { ...message.sections, preamble: "Temporary peer base" } } :
            message
      )
      // Exercise the real request hook twice without another before_agent_start.
      const replay = Effect.fnUntraced(function*(messages: typeof history) {
        return yield* inPiHome("context", () => session.extensionRunner.emitContext(messages))
      })
      const changed = getCurrentSystemMessage(yield* replay(override))
      assert.isTrue(changed?.sections?.preamble === "Temporary peer base")
      assert.isUndefined(changed?.sections?.latitude_policy)
      const restored = getCurrentSystemMessage(yield* replay(history))
      assert.isTrue(restored?.sections?.preamble === original.sections.preamble, "base was not restored")
      assert.isTrue(
        restored?.sections?.latitude_policy === original.sections.latitude_policy,
        "policy was not restored"
      )
    }))

  it.effect.each(["Latitude first", "Freehand first"] as const)(
    "%s: matches manual first, repeat and resume; no stale claims after disable",
    (order) =>
      Effect.gen(function*() {
        const manual = yield* openArm("manual")
        const companion = yield* openArm(order)
        const compare = Effect.fnUntraced(
          function*(left: typeof manual, right: typeof companion, user: string, tools?: Array<string>) {
            const baseline = yield* left.turn(user, true, tools)
            const actual = yield* right.turn(user, true, tools)
            assert.isTrue(Equal.equals(baseline.shared, actual.shared), "shared provider sections changed")
            assert.isTrue(yield* declarationsEqual(baseline.tools, actual.tools), "tool declarations changed")
          }
        )
        yield* compare(manual, companion, "First synthetic order.")
        yield* compare(manual, companion, "Repeat synthetic order.", ["read"])
        yield* manual.reload
        yield* companion.reload
        yield* compare(manual, companion, "After active reload.", ["read", "grep"])
        const resume = companion.session.sessionManager.getEntries()
        companion.session.extensionRunner.setFlagValue("freehand-off", true)
        yield* companion.reload
        yield* companion.turn("After disable.", false)

        const resumed = yield* openArm(order, { resume })
        const control = yield* openArm("manual", { resume: manual.session.sessionManager.getEntries() })
        yield* compare(control, resumed, "Resume synthetic order.")
        const off = yield* openArm(order, { resume, off: true })
        yield* off.turn("Disabled resume.", false)
      })
  )

  it.effect.each(["duplicate", "conflict"] as const)(
    "preserves %s project policy without injecting another",
    (existing) =>
      Effect.gen(function*() {
        const fixture = yield* openArm("Latitude first", { existing })
        yield* fixture.turn("Preserve project policy.", true)
      })
  )

  it.effect.each(["absent", "unknown", "stale"] as const)(
    "%s Freehand signal: no meter claim or policy",
    (state) =>
      Effect.gen(function*() {
        const fixture = yield* openArm(state)
        yield* fixture.turn("No confirmed meter.", false)
      })
  )

  it.effect("Freehand appends its meter to a synthetic read result only while enabled", () =>
    Effect.gen(function*() {
      const { cwd, session, inPiHome, transcript, reload } = yield* openArm("Latitude first")
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const input = { path: path.join(cwd, "parts.txt") }
      yield* fs.writeFileString(input.path, "part 012")
      const read = yield* inPiHome("synthetic read", () => createReadTool(cwd).execute("synthetic", input))
      const result = inPiHome("synthetic tool result", () => session.extensionRunner.emitToolResult({
        type: "tool_result",
        toolName: "read",
        toolCallId: "synthetic",
        input,
        content: read.content,
        isError: false,
        details: read.details
      }))
      const content = (yield* result)?.content
      const payload = content?.[0]
      const line = content?.[1]
      assert.isTrue(content?.length === 2 && payload?.type === "text" && payload.text === "part 012")
      assert.isTrue(
        line?.type === "text" && String.startsWith(line.text, "\n\n[freehand] turn ") &&
          String.includes(line.text, "%)") && String.includes(line.text, transcript)
      )
      session.extensionRunner.setFlagValue("freehand-off", true)
      yield* reload
      assert.isTrue((yield* result) === undefined)
    }))
})
