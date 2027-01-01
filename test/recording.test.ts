import { getAgentDir } from "@earendil-works/pi-coding-agent"
import { NodeServices } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { Array as Arr, Config, Deferred, Effect, Exit, Fiber, MutableRef, Option } from "effect"
import latitude from "../src/index.ts"
import { declarationsEqual, openRecording } from "./recording.ts"

const makeGate = Effect.gen(function*() {
  const entered = yield* Deferred.make<void>()
  const release = yield* Deferred.make<void>()
  const resumedInHome = yield* Deferred.make<boolean>()
  // Pi awaits this hook's Promise, not the fiber waiting on the SDK call.
  const runHook = Effect.runPromiseWith(yield* Effect.context())
  const pause = Effect.gen(function*() {
    const home = getAgentDir()
    yield* Deferred.succeed(entered, undefined)
    yield* Deferred.await(release)
    yield* Deferred.succeed(resumedInHome, getAgentDir() === home)
  })
  const interrupt = Effect.fnUntraced(function*<A, E>(call: Effect.Effect<A, E>, agentDir: string) {
    const workerHome = getAgentDir()
    const caller = yield* Effect.forkChild(call)
    yield* Deferred.await(entered)
    const stop = yield* Effect.forkChild(Fiber.interrupt(caller), { startImmediately: true })
    const held = getAgentDir() === agentDir
    yield* Deferred.succeed(release, undefined)
    yield* Fiber.join(stop)
    assert.isTrue(held)
    assert.isTrue(yield* Deferred.await(resumedInHome))
    assert.isTrue(Exit.hasInterrupts(yield* Fiber.await(caller)))
    assert.isTrue(getAgentDir() === workerHome)
  })
  return { pause: () => runHook(pause), interrupt }
})

layer(NodeServices.layer)("Pi recording provider", (it) => {
  it.effect("isolates the worker before Pi can refresh ambient provider availability", () =>
    Effect.gen(function*() {
      assert.strictEqual(yield* Config.String("PI_OFFLINE"), "1")
      assert.isTrue(Option.isNone(yield* Config.option(Config.String("LATITUDE_PARENT_CANARY"))))
    }))

  it.effect("keeps the disposable home until an interrupted non-cancellable reload settles", () =>
    Effect.gen(function*() {
      const gate = yield* makeGate
      const fixture = yield* openRecording({
        extensionFactories: [(pi) => {
          pi.on("session_start", ({ reason }) => reason === "reload" ? gate.pause() : undefined)
        }]
      })
      yield* gate.interrupt(fixture.reload, fixture.agentDir)
    }))

  it.effect("aborts an interrupted prompt and drains Pi before restoring the worker home", () =>
    Effect.gen(function*() {
      const gate = yield* makeGate
      const aborted = MutableRef.make(false)
      const fixture = yield* openRecording({
        extensionFactories: [(pi) => {
          pi.on("before_agent_start", gate.pause)
          pi.on("agent_settled", (event) => {
            MutableRef.set(aborted, event.aborted)
          })
        }]
      })
      yield* gate.interrupt(fixture.prompt("Interrupted synthetic request"), fixture.agentDir)
      assert.isTrue(MutableRef.get(aborted))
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
      assert.isTrue(yield* declarationsEqual(first.tools, second.tools))

      fixture.session.setActiveToolsByName(["read"])
      const changed = yield* fixture.prompt("Third synthetic request")
      assert.deepStrictEqual(Arr.map(changed.tools, (tool) => tool.name), ["read"])
      assert.isFalse(yield* declarationsEqual(first.tools, changed.tools))
      assert.isTrue(fixture.session.sessionFile === undefined)
    }))
})
