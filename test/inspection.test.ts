import { type ExtensionFactory, parseArgs } from "@earendil-works/pi-coding-agent"
import { NodeServices } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { Array, Effect, FileSystem, MutableRef, Path, String } from "effect"
import latitude from "../src/index.ts"
import { openRecording } from "./recording.ts"

type Fixture = Effect.Success<ReturnType<typeof openRecording>>
const marker = "inspection-private-"
const peer: ExtensionFactory = (pi) => {
  pi.on("before_agent_start", ({ systemPromptOptions }) => {
    systemPromptOptions.sections.other = `${marker}peer`
  })
}

// Pi dispatches registered slash commands before provider work. Supply only the notification
// sink on a copy of its UI, never mutate Pi's shared no-op context or print command output.
const inspect = Effect.fnUntraced(function*({ session, cwd, agentDir, inPiHome }: Fixture) {
  const runner = session.extensionRunner
  assert.isTrue(runner.getCommand("latitude") !== undefined, "missing /latitude command")
  const entries = session.sessionManager.getEntryCount()
  const notices = MutableRef.make(Array.empty<string>())
  runner.setUIContext({
    ...runner.getUIContext(),
    notify: (message) => MutableRef.update(notices, Array.append(message))
  }, "tui")
  const run = Effect.fnUntraced(function*(command: string) {
    const handled = MutableRef.make(false)
    yield* inPiHome("inspect", () => session.prompt(command, {
      preflightResult: (result) => MutableRef.set(handled, result === "handled")
    }))
    assert.isTrue(MutableRef.get(handled), "inspection not handled as a command")
    const messages = MutableRef.getAndSet(notices, [])
    assert.strictEqual(messages.length, 1, "expected one notification")
    const text = Array.join(messages, "")
    const privateValues = [marker, cwd, agentDir, session.sessionId, "transcript.json"]
    assert.isTrue(
      Array.every(privateValues, (value) => !String.includes(text, value)),
      "inspection exposed non-owned data"
    )
    return text
  })
  const status = yield* run("/latitude")
  assert.isTrue((yield* run("/latitude status")) === status, "status aliases differ")
  const prompt = yield* run("/latitude prompt")
  const policy = yield* run("/latitude policy")
  runner.setUIContext()
  assert.strictEqual(session.sessionManager.getEntryCount(), entries, "inspection wrote session entries")
  const labels = ["enabled", "requested", "effective", "source", "memory", "policy", "reason"]
  yield* Effect.forEach(labels, (label) => Effect.sync(() => {
    assert.isTrue(String.includes(String.toLowerCase(status), `${label}:`), `missing ${label} in status`)
  }), { discard: true })
  return { status, prompt, policy }
})

layer(NodeServices.layer)("Latitude inspection", (it) => {
  it.effect.each(["absent", "active", "conflict", "custom", "default"])(
    "reports only owned contributions before and after a run: %s",
    (scenario) =>
      Effect.gen(function*() {
        const path = yield* Path.Path
        const fs = yield* FileSystem.FileSystem
        const active = scenario === "active" || scenario === "conflict" || scenario === "default"
        const args = parseArgs(scenario === "default" ? ["--latitude-profile", "default"] : [])
        const heading = scenario === "conflict" ? "# Freehand context management\n\n" : ""
        const fixture = yield* openRecording({
          additionalExtensionPaths: active ? [path.resolve("node_modules/pi-freehand-memory/src/index.ts")] : [],
          extensionFactories: [peer, latitude],
          flags: Array.fromIterable(args.unknownFlags),
          systemPrompt: scenario === "custom" ? `${marker}custom` : undefined,
          appendSystemPrompt: [`${marker}addendum`],
          agentsFiles: [{ path: `/fixture/${marker}path/AGENTS.md`, content: `${heading}${marker}project` }]
        })
        const before = yield* inspect(fixture)
        assert.isTrue(/Enabled: yes/.test(before.status), "expected enabled status")
        assert.isTrue(/Memory: pending/.test(before.status), "expected pending status")
        assert.isTrue(/\bpending\b/i.test(before.prompt), "expected pending prompt explanation")
        assert.isTrue(/\bpending\b/i.test(before.policy), "expected pending policy explanation")

        const request = yield* fixture.prompt(`${marker}user`)
        const after = yield* inspect(fixture)
        assert.isFalse(/\bpending\b/i.test(after.status), "status remained pending")
        assert.isTrue(
          String.includes(after.status, active ? "Memory: active" : "Memory: inactive"),
          "wrong memory status"
        )
        if (scenario === "absent") assert.isTrue(/meter-free/i.test(after.status), "missing meter-free status")
        if (scenario === "conflict") assert.isTrue(/Policy: conflict/.test(after.status), "missing conflict status")
        if (scenario === "default") {
          assert.isTrue(
            /Requested: default\nEffective: default\nSource: flag/.test(after.status),
            "wrong profile status"
          )
          assert.isTrue(/prompt skipped: default profile/.test(after.prompt), "expected default prompt explanation")
        } else if (scenario === "custom") {
          assert.isTrue(/prompt skipped: existing custom/.test(after.prompt), "expected custom prompt explanation")
        } else {
          assert.isTrue(after.prompt === request.sections.preamble, "prompt differs from owned provider preamble")
        }
        if (scenario === "active" || scenario === "default") {
          const policy = yield* fs.readFileString("docs/reference/context-management.md")
          assert.isTrue(after.policy === policy, "policy differs from owned reference bytes")
        } else {
          assert.isTrue(/policy skipped: .+/.test(after.policy), "missing policy explanation")
          if (scenario === "conflict") assert.isTrue(/conflict/.test(after.policy), "policy conflict not explained")
        }
      })
  )

  it.effect("reports a malformed SDK off flag without echoing it or changing the prompt", () =>
    Effect.gen(function*() {
      const path = yield* Path.Path
      const additionalExtensionPaths = [path.resolve("node_modules/pi-freehand-memory/src/index.ts")]
      const malformed = `${marker}off`
      const control = yield* openRecording({ additionalExtensionPaths, extensionFactories: [peer] }).pipe(
        Effect.flatMap((stock) => stock.prompt(`${marker}user`)),
        Effect.scoped
      )
      const fixture = yield* openRecording({
        additionalExtensionPaths,
        extensionFactories: [peer, latitude],
        flags: [["latitude-off", malformed]],
        expectedStartupError: "Invalid --latitude-off. Use a boolean or omit the flag."
      })
      assert.isTrue(fixture.session.extensionRunner.getFlagValues().get("latitude-off") === malformed)
      const before = yield* inspect(fixture)
      const request = yield* fixture.prompt(`${marker}user`)
      assert.isTrue(request.sections.freehand !== undefined, "Freehand not active")
      assert.isTrue(request.sections.preamble === control.sections.preamble, "base prompt changed")
      assert.isTrue(request.sections.latitude_policy === undefined, "unexpected policy")
      const after = yield* inspect(fixture)
      yield* Effect.forEach([before, after], (result) => Effect.sync(() => {
        assert.isTrue(/Enabled: no\nRequested: Invalid\nEffective: unchanged\nSource: flag/.test(result.status))
        assert.isTrue(
          Array.every(
            [result.status, result.prompt, result.policy],
            (text) => String.includes(text, "invalid --latitude-off; use a boolean or omit the flag")
          )
        )
      }), { discard: true })
    }))

  it.effect.each([{ off: true, reason: "opt-out" }, { off: false, reason: "invalid profile" }])(
    "explains $reason without echoing raw flags",
    ({ off }) =>
      Effect.gen(function*() {
        const args = parseArgs([...(off ? ["--latitude-off"] : []), "--latitude-profile", `${marker}invalid`])
        assert.lengthOf(args.diagnostics, 0)
        const fixture = yield* openRecording({
          extensionFactories: [peer, latitude],
          flags: Array.fromIterable(args.unknownFlags),
          expectedStartupError: off
            ? undefined
            : "Invalid --latitude-profile. Use latitude or default, or --latitude-off."
        })
        const before = yield* inspect(fixture)
        yield* fixture.prompt(`${marker}user`)
        const after = yield* inspect(fixture)
        const reason = off ? "disabled by --latitude-off" : "invalid profile"
        yield* Effect.forEach([before, after], (result) => Effect.sync(() => {
          assert.isTrue(/Enabled: no/.test(result.status), "expected disabled status")
          assert.isTrue(
            Array.every([result.status, result.prompt, result.policy], (text) => String.includes(text, reason)),
            "missing reason for disabled contributions"
          )
        }), { discard: true })
      })
  )
})
