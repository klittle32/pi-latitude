import { NodeServices } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { Array as Arr, Config, Effect, Option } from "effect"
import latitude from "../src/index.ts"
import { declarationsEqual, openRecording } from "./recording.ts"

layer(NodeServices.layer)("Pi recording provider", (it) => {
  it.effect("isolates the worker before Pi can refresh ambient provider availability", () =>
    Effect.gen(function*() {
      assert.strictEqual(yield* Config.String("PI_OFFLINE"), "1")
      assert.isTrue(Option.isNone(yield* Config.option(Config.String("LATITUDE_PARENT_CANARY"))))
    }))

  it.effect("retains tool declarations after reload and detects a real request missing grep", () =>
    Effect.gen(function*() {
      const fixture = yield* openRecording({ extensionFactories: [latitude] })
      const first = yield* fixture.prompt("First synthetic request")
      assert.strictEqual(first.provider, "faux")
      assert.strictEqual(first.model, "faux-1")
      assert.isTrue(first.user === "First synthetic request")
      assert.deepStrictEqual(Arr.map(first.tools, (tool) => tool.name), ["read", "grep"])

      yield* fixture.reload
      const second = yield* fixture.prompt("Second synthetic request")
      assert.isTrue(second.user === "Second synthetic request")
      assert.isTrue(declarationsEqual(first.tools, second.tools))

      fixture.session.setActiveToolsByName(["read"])
      const changed = yield* fixture.prompt("Third synthetic request")
      assert.deepStrictEqual(Arr.map(changed.tools, (tool) => tool.name), ["read"])
      assert.isFalse(declarationsEqual(first.tools, changed.tools))
      assert.isTrue(fixture.session.sessionFile === undefined)
    }))
})
