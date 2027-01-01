import {
  contentText,
  declarationsEqual as sameTool,
  fauxAssistantMessage,
  fauxProvider,
  getCurrentSystemMessage,
  InMemoryCredentialStore,
  type Tool,
  toToolDeclaration
} from "@earendil-works/pi-ai"
import {
  createAgentSession,
  DefaultPackageManager,
  DefaultResourceLoader,
  type ExtensionFactory,
  ModelRuntime,
  type SessionEntry,
  SessionManager,
  type SessionStartEvent,
  SettingsManager,
  type Skill
} from "@earendil-works/pi-coding-agent"
import { vi } from "@effect/vitest"
import { Array as Arr, Config, Effect, Exit, Fiber, FileSystem, MutableRef, Number, Option, Ref, Schema } from "effect"

export interface Recording {
  readonly content: string
  readonly sections: Readonly<Record<string, string | null>>
  readonly tools: ReadonlyArray<Tool>
  readonly user: string
  readonly model: string
  readonly provider: string
}

export const declarationsEqual = Effect.fn("declarationsEqual")(
  function*(left: ReadonlyArray<Tool>, right: ReadonlyArray<Tool>) {
    return Arr.makeEquivalence(sameTool)(left, right)
  }
)

// Never include Pi exceptions, paths, transcript text or request data in test diagnostics.
class RecordingError extends Schema.TaggedError<RecordingError, { readonly brand: unique symbol }>()("RecordingError", {
  phase: Schema.String
}) {}

export const openRecording = Effect.fn("openRecording")(function*(options: {
  readonly installSource?: string | undefined
  readonly systemPrompt?: string | undefined
  readonly appendSystemPrompt?: ReadonlyArray<string> | undefined
  readonly extensionFactories?: ReadonlyArray<ExtensionFactory> | undefined
  readonly additionalExtensionPaths?: ReadonlyArray<string> | undefined
  readonly flags?: ReadonlyArray<readonly [string, boolean | string]> | undefined
  readonly agentsFiles?: ReadonlyArray<{ path: string; content: string }> | undefined
  readonly skills?: ReadonlyArray<Skill> | undefined
  readonly tools?: ReadonlyArray<string> | undefined
  readonly mode?: "print" | "tui" | undefined
  readonly sessionStartEvent?: SessionStartEvent | undefined
  readonly resumeEntries?: ReadonlyArray<SessionEntry> | undefined
  readonly expectedStartupError?: string | undefined
} = {}) {
  // Fail closed if a runner overrides our worker pool (e.g. --pool=forks).
  const isolated = yield* Config.option(Config.String("LATITUDE_ISOLATED_WORKER"))
  if (!Option.contains(isolated, "1")) return yield* new RecordingError({ phase: "worker isolation" })
  const fs = yield* FileSystem.FileSystem
  const cwd = yield* fs.makeTempDirectoryScoped()
  const agentDir = yield* fs.makeTempDirectoryScoped()

  // Isolated Vitest workers, sequential tests only. Even with noSkills, Pi enumerates
  // HOME/.agents. Scope stubs per call so paired recordings never share a home.
  const pi = Effect.fnUntraced(function*<A>(phase: string, run: () => Promise<A>, abort?: () => Promise<void>) {
    return yield* Effect.acquireUseRelease(
      Effect.sync(() =>
        // Freehand uses the OS temp directory for in-memory sessions.
        vi.stubEnv("HOME", agentDir).stubEnv("PI_CODING_AGENT_DIR", agentDir).stubEnv("PI_OFFLINE", "1")
          .stubEnv("TMPDIR", agentDir).stubEnv("TEMP", agentDir).stubEnv("TMP", agentDir)
      ),
      () => {
        const call = Effect.tryPromise({ try: run, catch: () => new RecordingError({ phase }) })
        // Interrupting tryPromise alone abandons the wait, not Pi's work in this home.
        if (abort === undefined) return Effect.uninterruptible(call)
        // Keep the caller interruptible so it can request abort. Even if abort fails
        // or returns early, the original Promise must settle before we unstub.
        return Effect.acquireUseRelease(
          Effect.forkChild(call, { startImmediately: true, uninterruptible: true }),
          Fiber.join,
          (pending, exit) => {
            if (!Exit.hasInterrupts(exit)) return Effect.void
            return Effect.ensuring(
              Effect.tryPromise({ try: abort, catch: () => new RecordingError({ phase: "abort" }) }),
              Fiber.await(pending)
            )
          }
        )
      },
      () => Effect.sync(() => vi.unstubAllEnvs())
    )
  })

  const { installSource } = options
  if (installSource !== undefined) {
    const settingsManager = SettingsManager.create(cwd, agentDir, { projectTrusted: false })
    const manager = new DefaultPackageManager({ cwd, agentDir, settingsManager, commandOutput: "capture" })
    yield* pi("install", () => manager.installAndPersist(installSource))
    yield* pi("persist", () => settingsManager.flush())
  }
  const settingsManager = installSource === undefined ?
    SettingsManager.inMemory({ retry: { enabled: false } }) :
    SettingsManager.create(cwd, agentDir, { projectTrusted: false })
  const resourceLoader = new DefaultResourceLoader({
    cwd,
    agentDir,
    settingsManager,
    noExtensions: installSource === undefined,
    noSkills: true,
    noContextFiles: true,
    noPromptTemplates: true,
    noThemes: true,
    extensionFactories: [...options.extensionFactories ?? []],
    additionalExtensionPaths: [...options.additionalExtensionPaths ?? []],
    skillsOverride: () => ({ skills: [...options.skills ?? []], diagnostics: [] }),
    agentsFilesOverride: () => ({ agentsFiles: [...options.agentsFiles ?? []] }),
    ...(options.systemPrompt === undefined ? {} : { systemPrompt: options.systemPrompt }),
    appendSystemPrompt: [...options.appendSystemPrompt ?? []]
  })
  yield* pi("load", () => resourceLoader.reload())
  const faux = fauxProvider({ api: "faux" })
  const model = faux.getModel()
  const modelRuntime = yield* Effect.acquireRelease(
    pi("models", () => ModelRuntime.create({
      credentials: new InMemoryCredentialStore(),
      modelsPath: null,
      refreshOnCreate: false,
      allowModelNetwork: false
    })),
    (runtime) => Effect.orDie(pi("dispose models", () => runtime.dispose()))
  )
  // AgentSessionRuntime takes over shutdown and disposal during real session switches.
  const owned = yield* Ref.make(true)
  const transferSession = Ref.set(owned, false)
  const { session } = yield* Effect.acquireRelease(
    pi("session", () => {
      modelRuntime.registerNativeProvider(faux.provider)
      return createAgentSession({
        cwd,
        agentDir,
        sessionManager: SessionManager.inMemory(cwd, undefined, [...options.resumeEntries ?? []]),
        settingsManager,
        resourceLoader,
        modelRuntime,
        model,
        tools: [...options.tools ?? ["read", "grep"]],
        ...(options.sessionStartEvent === undefined ? {} : { sessionStartEvent: options.sessionStartEvent })
      })
    }),
    ({ session }) => Effect.gen(function*() {
      if (yield* Ref.get(owned)) session.dispose()
    })
  )
  // Pi callbacks are synchronous. Keep only counts/booleans and the current projection.
  const expected = MutableRef.make(Option.fromUndefinedOr(options.expectedStartupError))
  const failed = MutableRef.make(false)
  const check = Effect.suspend(() => {
    if (
      resourceLoader.getExtensions().errors.length !== 0 || MutableRef.get(failed) ||
      Option.isSome(MutableRef.get(expected))
    ) {
      return Effect.fail(new RecordingError({ phase: "extensions" }))
    }
    if (
      session.model?.provider !== model.provider || session.model.id !== model.id || session.model.api !== model.api
    ) {
      return Effect.fail(new RecordingError({ phase: "unexpected model" }))
    }
    return Effect.void
  })
  yield* Effect.addFinalizer(() => Effect.orDie(Effect.gen(function*() {
    if (!(yield* Ref.get(owned))) return
    yield* pi("abort", () => session.abort())
    yield* pi("shutdown", () => session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" }))
    yield* check
  })))
  yield* Effect.forEach(
    options.flags ?? [],
    ([name, value]) => Effect.sync(() => session.extensionRunner.setFlagValue(name, value)),
    { discard: true }
  )
  yield* pi("bind", () => session.bindExtensions({
    mode: options.mode ?? "print",
    onError: ({ event, error }) => {
      if (event === "session_start" && Option.contains(MutableRef.get(expected), error)) {
        MutableRef.set(expected, Option.none())
      } else MutableRef.set(failed, true)
    }
  }))
  yield* check

  const prompt = Effect.fn("recordPrompt")(function*(text: string) {
    yield* check
    const captured = MutableRef.make(Option.none<Recording>())
    const previous = faux.state.callCount
    // Capture at the actual provider, not in before_agent_start or session.systemPrompt.
    // Pi replays later system messages as section and tool deltas on repeated turns.
    faux.setResponses([({ messages }, _options, _state, requestModel) => {
      const system = getCurrentSystemMessage(messages)
      const user = Arr.findLast(messages, (message) => message.role === "user")
      if (system !== undefined && Option.isSome(user)) {
        MutableRef.set(
          captured,
          Option.some({
            content: contentText(system.content),
            sections: system.sections ?? {},
            tools: Arr.map(system.toolsAdded ?? [], toToolDeclaration),
            user: contentText(user.value.content),
            model: requestModel.id,
            provider: requestModel.provider
          })
        )
      }
      return fauxAssistantMessage("recorded", { timestamp: 1 })
    }])
    yield* pi("prompt", () => session.prompt(text), () => session.abort())
    yield* check
    const request = MutableRef.get(captured)
    if (
      Option.isNone(request) || faux.state.callCount !== Number.increment(previous) ||
      session.getLastAssistantText() !== "recorded"
    ) {
      return yield* new RecordingError({ phase: "provider response" })
    }
    return request.value
  })
  const reload = Effect.andThen(pi("reload", () => session.reload()), check)
  return { cwd, agentDir, session, prompt, reload, inPiHome: pi, transferSession }
})
