import { fauxAssistantMessage, fauxProvider, getCurrentSystemMessage } from "@earendil-works/pi-ai"
import {
  type AgentSession,
  AgentSessionRuntime,
  createAgentSessionFromServices,
  type ExtensionFactory
} from "@earendil-works/pi-coding-agent"
import { NodePath, NodeServices } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { Array, Context, Effect, Equal, FileSystem, Layer, MutableRef, Number, Path, Ref, String } from "effect"
import latitude, { makeLatitude } from "../src/index.ts"
import { Assets, makeLifetime, StartupError } from "../src/runtime.ts"
import { declarationsEqual, openRecording } from "./recording.ts"

type Fixture = Effect.Success<ReturnType<typeof openRecording>>

// SDK boundary: rebuild only the extension instances. Both sessions use the same isolated
// project, resource loader, settings and recording provider; never select a fallback model.
const takeRuntime = Effect.fn("takeRuntime")(function*({ session, cwd, agentDir, inPiHome, transferSession }: Fixture) {
  const { settingsManager, modelRuntime, resourceLoader, model } = session
  assert.isDefined(model)
  const services = { cwd, agentDir, settingsManager, modelRuntime, resourceLoader, diagnostics: [] }
  const runFactory = Effect.runPromiseWith(yield* Effect.context())
  // Keep construction, ownership transfer and registration of the new finalizer atomic.
  return yield* Effect.acquireRelease(
    Effect.gen(function*() {
      const host = new AgentSessionRuntime(session, services, (target) => runFactory(Effect.gen(function*() {
        yield* Effect.promise(() => resourceLoader.reload())
        const next = yield* Effect.promise(() => createAgentSessionFromServices({ ...target, services, model }))
        return { ...next, services, diagnostics: [] }
      })))
      yield* transferSession
      return host
    }),
    (host) => Effect.orDie(inPiHome("quit", () => host.dispose()))
  )
})

const assertOneHandler = Effect.fn("assertOneHandler")(function*(session: AgentSession) {
  const { extensions } = session.resourceLoader.getExtensions()
  yield* Effect.forEach(["session_start", "session_shutdown"], (event) => Effect.sync(() => {
    const counts = Array.map(extensions, (entry) => entry.handlers.get(event)?.length ?? 0)
    assert.strictEqual(Number.sumAll(counts), 1, `expected one ${event} handler`)
  }), { discard: true })
})

layer(NodeServices.layer)("Latitude lifecycle", (it) => {
  it.effect("loads both packaged assets verbatim and binds one instance in print mode", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const context = yield* Layer.build(Assets.layer)
      const assets = Context.get(context, Assets)
      assert.isTrue(assets.prompt === (yield* fs.readFileString("docs/reference/latitude.md")))
      assert.isTrue(assets.policy === (yield* fs.readFileString("docs/reference/context-management.md")))
      const recording = yield* openRecording({ extensionFactories: [latitude] })
      yield* assertOneHandler(recording.session)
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
      const fixture = yield* openRecording({ extensionFactories: [yield* makeLatitude(assets)] })
      const { session, cwd, agentDir, reload, inPiHome } = fixture
      assert.deepStrictEqual(yield* Ref.get(events), ["start"])
      yield* inPiHome("rebind", () => session.bindExtensions({ mode: "print" }))
      yield* reload
      yield* assertOneHandler(session)
      const reloaded = ["start", "stop", "start", "stop", "start"]
      assert.deepStrictEqual(yield* Ref.get(events), reloaded)

      const target = yield* fs.makeTempFileScoped({ directory: agentDir, suffix: ".jsonl" })
      yield* Effect.scoped(Effect.gen(function*() {
        const runtime = yield* takeRuntime(fixture)
        runtime.setRebindSession((next) => next.bindExtensions({ mode: "print" }))
        const result = yield* inPiHome("switch", () => runtime.switchSession(target, { cwdOverride: cwd }))
        assert.isFalse(result.cancelled)
        assert.isTrue(runtime.session !== session)
        yield* assertOneHandler(runtime.session)
        assert.deepStrictEqual(yield* Ref.get(events), [...reloaded, "stop", "start"])
      }))
      assert.deepStrictEqual(yield* Ref.get(events), [...reloaded, "stop", "start", "stop"])
    }))

  it.effect("resets confirmed Freehand status and provider guidance on a real switch to disabled", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const reference = yield* fs.readFileString("docs/reference/latitude.md")
      const safe = String.replace(reference, /^The resource meter reports [^\n]+\n\n/m, "")
      assert.isTrue(safe !== reference)
      const fixture = yield* openRecording({
        additionalExtensionPaths: [
          path.resolve("src/index.ts"),
          path.resolve("node_modules/pi-freehand-memory/src/index.ts")
        ]
      })
      const { agentDir, cwd, inPiHome } = fixture
      const before = yield* fixture.prompt("Before switch")
      assert.isTrue(
        before.sections.preamble === reference && before.sections.freehand !== undefined &&
          before.sections.latitude_policy !== undefined
      )

      const target = yield* fs.makeTempFileScoped({ directory: agentDir, suffix: ".jsonl" })
      const runtime = yield* takeRuntime(fixture)
      const failed = MutableRef.make(false)
      runtime.setRebindSession((next) => {
        next.extensionRunner.setFlagValue("freehand-off", true)
        return next.bindExtensions({ mode: "print", onError: () => MutableRef.set(failed, true) })
      })
      const result = yield* inPiHome("switch", () => runtime.switchSession(target, { cwdOverride: cwd }))
      const next = runtime.session
      assert.isTrue(!result.cancelled && next !== fixture.session && next.sessionFile === target)
      const runner = next.extensionRunner
      assert.isTrue(runner.getFlags().has("freehand-off") && runner.getCommand("latitude") !== undefined)
      const pending = MutableRef.make(false)
      runner.setUIContext({
        ...runner.getUIContext(),
        notify: (text) => MutableRef.set(pending, String.includes(text, "Memory: pending\nPolicy: pending"))
      }, "tui")
      yield* inPiHome("replacement status", () => next.prompt("/latitude status"))
      runner.setUIContext()
      assert.isTrue(MutableRef.get(pending), "previous session status survived replacement")

      // The recorder's prompt is bound to the retired session. Queue a fresh faux reply
      // on the same offline runtime and keep only the replacement request verdict.
      const faux = fauxProvider({ api: "faux" })
      const clean = MutableRef.make(false)
      faux.setResponses([({ messages }) => {
        const sections = getCurrentSystemMessage(messages)?.sections
        MutableRef.set(
          clean,
          sections?.preamble === safe && sections.freehand === undefined &&
            sections.latitude_policy === undefined
        )
        return fauxAssistantMessage("recorded")
      }])
      assert.isTrue(next.model?.provider === faux.provider.id && next.model.id === faux.getModel().id)
      yield* inPiHome("replacement prompt", () => {
        next.modelRuntime.registerNativeProvider(faux.provider)
        return next.prompt("After switch")
      })
      assert.isFalse(MutableRef.get(failed))
      assert.isTrue(faux.state.callCount === 1 && MutableRef.get(clean), "stale guidance in replacement request")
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
        extensionFactories: [peer, yield* makeLatitude(missing), observer],
        expectedStartupError: "Latitude disabled: cannot load latitude.md. Reinstall Latitude and reload Pi."
      })
      const run = yield* failed.prompt("synthetic")
      assert.isTrue(MutableRef.get(observed))
      assert.isTrue(run.content === "synthetic forced prompt")
      assert.isTrue(Equal.equals(run.sections, baseline.sections))
      assert.isTrue(run.content === baseline.content)
      assert.isTrue(yield* declarationsEqual(run.tools, baseline.tools))
      assert.isTrue(run.user === baseline.user)
    }))
})
