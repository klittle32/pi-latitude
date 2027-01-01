import {
  type AgentSession,
  AgentSessionRuntime,
  type AgentSessionServices,
  createAgentSessionFromServices,
  type CreateAgentSessionRuntimeFactory,
  type ExtensionFactory
} from "@earendil-works/pi-coding-agent"
import { NodePath, NodeServices } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { Array, Context, Effect, Equal, FileSystem, Layer, MutableRef, Number, Ref, String } from "effect"
import latitude, { makeLatitude } from "../src/index.ts"
import { Assets, makeLifetime, StartupError } from "../src/runtime.ts"
import { declarationsEqual, openRecording } from "./recording.ts"

// SDK boundary: rebuild only the extension instances. Both sessions use the same isolated
// project, resource loader, settings and recording provider; never select a fallback model.
const replacement = (services: AgentSessionServices, session: AgentSession): CreateAgentSessionRuntimeFactory => {
  const model = session.model
  assert.isDefined(model)
  return (target) => Effect.runPromise(Effect.gen(function*() {
    yield* Effect.promise(() => services.resourceLoader.reload())
    const next = yield* Effect.promise(() => createAgentSessionFromServices({ ...target, services, model }))
    return { ...next, services, diagnostics: [] }
  }))
}

const assertOneHandler = (session: AgentSession) => {
  const { extensions } = session.resourceLoader.getExtensions()
  for (const event of ["session_start", "session_shutdown"]) {
    assert.lengthOf(Array.flatMap(extensions, (entry) => entry.handlers.get(event) ?? []), 1)
  }
}

layer(NodeServices.layer)("Latitude lifecycle", (it) => {
  it.effect("loads both packaged assets verbatim and binds one instance in print mode", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const context = yield* Layer.build(Assets.layer)
      const assets = Context.get(context, Assets)
      assert.isTrue(assets.prompt === (yield* fs.readFileString("docs/reference/latitude.md")))
      assert.isTrue(assets.policy === (yield* fs.readFileString("docs/reference/context-management.md")))
      const recording = yield* openRecording({ extensionFactories: [latitude] })
      assertOneHandler(recording.session)
      const blankPolicy = FileSystem.layerNoop({
        readFileString: (path) => Effect.succeed(String.endsWith(path, "latitude.md") ? assets.prompt : " \n")
      })
      const invalid = Assets.layer.pipe(Layer.provide(blankPolicy))
      const error = yield* Effect.flip(Layer.build(invalid))
      assert.strictEqual(error.asset, "context-management.md")
    }))

  it.effect("releases the old runtime before every rebind, reload, switch and final shutdown", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const events = yield* Ref.make(Array.empty<string>())
      const track = Layer.effectDiscard(Effect.acquireRelease(
        Ref.update(events, Array.append("start")),
        () => Ref.update(events, Array.append("stop"))
      ))
      const assets = Layer.merge(track, Layer.succeed(Assets)({ prompt: "test", policy: "test" }))
      const { session, cwd, agentDir, reload, inPiHome, transferSession } = yield* openRecording({
        extensionFactories: [makeLatitude(assets)]
      })
      assert.deepStrictEqual(yield* Ref.get(events), ["start"])
      yield* inPiHome("rebind", () => session.bindExtensions({ mode: "print" }))
      yield* reload
      assertOneHandler(session)
      const reloaded = ["start", "stop", "start", "stop", "start"]
      assert.deepStrictEqual(yield* Ref.get(events), reloaded)

      const { settingsManager, modelRuntime, resourceLoader } = session
      const services = { cwd, agentDir, settingsManager, modelRuntime, resourceLoader, diagnostics: [] }
      const target = yield* fs.makeTempFileScoped({ suffix: ".jsonl" })
      yield* Effect.scoped(Effect.gen(function*() {
        const runtime = yield* Effect.acquireRelease(
          Effect.sync(() => {
            const host = new AgentSessionRuntime(session, services, replacement(services, session))
            transferSession()
            return host
          }),
          (host) => Effect.orDie(inPiHome("quit", () => host.dispose()))
        )
        runtime.setRebindSession((next) => next.bindExtensions({ mode: "print" }))
        const result = yield* inPiHome("switch", () => runtime.switchSession(target, { cwdOverride: cwd }))
        assert.isFalse(result.cancelled)
        assert.isTrue(runtime.session !== session)
        assertOneHandler(runtime.session)
        assert.deepStrictEqual(yield* Ref.get(events), [...reloaded, "stop", "start"])
      }))
      assert.deepStrictEqual(yield* Ref.get(events), [...reloaded, "stop", "start", "stop"])
    }))

  it.effect("cleans up failed starts and allows retry and repeated shutdown", () =>
    Effect.gen(function*() {
      const alive = yield* Ref.make(0)
      const broken = yield* Ref.make(false)
      const lifetime = yield* makeLifetime(Layer.effect(
        Assets,
        Effect.gen(function*() {
          yield* Effect.acquireRelease(Ref.update(alive, Number.increment), () => Ref.update(alive, Number.decrement))
          if (yield* Ref.get(broken)) return yield* new StartupError({ asset: "context-management.md" })
          return Assets.of({ prompt: "test", policy: "test" })
        })
      ))
      yield* lifetime.start
      yield* Ref.set(broken, true)
      const error = yield* Effect.flip(lifetime.start)
      assert.strictEqual(error._tag, "StartupError")
      assert.strictEqual(yield* Ref.get(alive), 0)
      yield* Ref.set(broken, false)
      yield* lifetime.start
      assert.strictEqual(yield* Ref.get(alive), 1)
      yield* lifetime.shutdown
      yield* lifetime.shutdown
      assert.strictEqual(yield* Ref.get(alive), 0)
    }))

  it.effect("reports a missing asset once and preserves a peer's forced prompt and tools", () =>
    Effect.gen(function*() {
      const peer: ExtensionFactory = (pi) => {
        pi.on("before_agent_start", () => ({ systemPrompt: "synthetic forced prompt" }))
      }
      const systemPrompt = "synthetic user prompt"
      const observed = MutableRef.make(false)
      const observer: ExtensionFactory = (pi) => {
        pi.on("before_agent_start", ({ systemPromptOptions }) => {
          MutableRef.set(
            observed,
            systemPromptOptions.customPrompt === systemPrompt &&
              systemPromptOptions.forceSystemPrompt === "synthetic forced prompt"
          )
        })
      }
      const control = yield* openRecording({ systemPrompt, extensionFactories: [peer] })
      const baseline = yield* control.prompt("synthetic")
      const missing = Assets.layer.pipe(Layer.provide(Layer.merge(NodePath.layer, FileSystem.layerNoop({}))))
      const failed = yield* openRecording({
        systemPrompt,
        extensionFactories: [peer, makeLatitude(missing), observer],
        expectedStartupError: "Latitude disabled: cannot load latitude.md. Reinstall Latitude and reload Pi."
      })
      const run = yield* failed.prompt("synthetic")
      assert.isTrue(MutableRef.get(observed))
      assert.isTrue(run.content === "synthetic forced prompt")
      assert.isTrue(Equal.equals(run.sections, baseline.sections))
      assert.isTrue(run.content === baseline.content)
      assert.isTrue(declarationsEqual(run.tools, baseline.tools))
      assert.isTrue(run.user === baseline.user)
    }))
})
