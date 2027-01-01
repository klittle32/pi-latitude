import { getCurrentSystemMessage } from "@earendil-works/pi-ai"
import { NodeServices } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { Array as Arr, Effect, Equal, FileSystem, Path, String as Str } from "effect"
import { declarationsEqual, openRecording } from "./recording.ts"

layer(NodeServices.layer)("Freehand 0.1.0 request-only capability probe", (it) => {
  const scenarios = Arr.flatMap(
    ["probe first", "peer first", "absent"],
    (order) =>
      Arr.map(order === "absent" ? [false] : [false, true], (off) => ({
        order,
        off,
        name: off ? `${order} --freehand-off` : order
      }))
  )
  it.effect.each(scenarios)("$name: first request and repeat", ({ order, off }) =>
    Effect.gen(function*() {
      const path = yield* Path.Path
      const fs = yield* FileSystem.FileSystem
      const probe = path.resolve("test/fixtures/probe.ts")
      const peer = path.resolve("node_modules/pi-freehand-memory/src/index.ts")
      const paths = order === "absent" ? [probe] : order === "peer first" ? [peer, probe] : [probe, peer]
      const { agentDir, session, prompt, reload } = yield* openRecording({
        additionalExtensionPaths: paths,
        flags: off ? [["freehand-off", true]] : [],
        appendSystemPrompt: ["Unrelated <freehand> `[freehand]` resource meter </freehand> text"]
      })
      const names = Effect.fnUntraced(function*(entries: ReadonlyArray<string>) {
        return Arr.map(entries, (entry) => path.basename(entry))
      })
      assert.isTrue(Equal.equals(yield* names(session.extensionRunner.getExtensionPaths()), yield* names(paths)))
      assert.strictEqual(session.extensionRunner.getFlags().has("freehand-off"), order !== "absent")
      assert.isTrue(session.sessionFile === undefined)
      const sidecar = path.join(agentDir, `pi-freehand-memory-${session.sessionId}`)
      const transcript = path.join(sidecar, "transcript.json")
      const active = !off && order !== "absent"
      assert.strictEqual(yield* fs.exists(transcript), active)
      assert.strictEqual(yield* fs.exists(path.join(sidecar, "transcript.last_good.json")), active)

      yield* Effect.forEach(["First", "Repeat"], (user) => Effect.gen(function*() {
        if (user === "Repeat") session.setActiveToolsByName(["read"])
        const request = yield* prompt(user)
        const durable = getCurrentSystemMessage(session.messages)
        const early = active && order === "peer first" ? "seen" : "unseen"
        assert.isTrue(durable?.sections?.probe_order === `<probe_order>\n${early}\n</probe_order>`)
        assert.isTrue(durable?.sections?.preamble === "probe base" && durable.sections.probe_policy === undefined)
        assert.strictEqual(request.sections.freehand !== undefined, active)
        if (active) assert.isTrue(Str.includes(request.sections.freehand ?? "", transcript))
        const expected = active ?
          {
            ...durable?.sections,
            preamble: "probe with meter",
            probe_policy: "<probe_policy>\npolicy\n</probe_policy>"
          } :
          durable?.sections
        assert.isTrue(Equal.equals(request.sections, expected))
        assert.isTrue(request.content === "" && request.user === user)
        assert.isTrue(yield* declarationsEqual(request.tools, durable?.toolsAdded ?? []))
        assert.deepStrictEqual(
          Arr.map(request.tools, (tool) => tool.name),
          user === "Repeat" ? ["read"] : ["read", "grep"]
        )
      }), { discard: true })

      if (active) {
        session.extensionRunner.setFlagValue("freehand-off", true)
        yield* reload
        assert.isFalse(yield* fs.exists(sidecar))
        const after = yield* prompt("After disable")
        assert.isTrue(after.sections.freehand === undefined && after.sections.probe_policy === undefined)
        assert.isTrue(after.sections.preamble === "probe base")
      }
    }))

  it.effect("does not upgrade an identical user-supplied preamble", () =>
    Effect.gen(function*() {
      const path = yield* Path.Path
      const { prompt } = yield* openRecording({
        systemPrompt: "probe base",
        additionalExtensionPaths: [
          path.resolve("test/fixtures/probe.ts"),
          path.resolve("node_modules/pi-freehand-memory/src/index.ts")
        ]
      })
      const { sections } = yield* prompt("Explicit base")
      assert.isTrue(sections.freehand !== undefined && sections.preamble === "probe base")
      assert.isTrue(sections.probe_order === undefined && sections.probe_policy === undefined)
    }))
})
