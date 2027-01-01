import type { ExtensionFactory } from "@earendil-works/pi-coding-agent"
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem"
import * as NodePath from "@effect/platform-node/NodePath"
import { Effect, Layer, Ref, Schema } from "effect"
import { Flag, select } from "./config.ts"
import { inspect } from "./inspection.ts"
import { project } from "./projection.ts"
import { baseText, selectBase } from "./prompt.ts"
import { Assets, makeLifetime, type StartupError, Status, turnStatus } from "./runtime.ts"

class InvalidFlag extends Schema.TaggedError<InvalidFlag, { readonly brand: unique symbol }>()(
  "InvalidFlag",
  { flag: Flag }
) {
  override get message() {
    return this.flag === "latitude-off"
      ? "Invalid --latitude-off. Use a boolean or omit the flag."
      : "Invalid --latitude-profile. Use latitude or default, or --latitude-off."
  }
}

/** Pi awaits these callbacks and reports rejected, sanitized startup errors even in print mode. */
export const makeLatitude = (assets: Layer.Layer<Assets, StartupError>): ExtensionFactory => (pi) => {
  const lifetime = Effect.runSync(makeLifetime(assets))
  pi.registerFlag("latitude-off", {
    type: "boolean",
    description: "Disable Latitude without changing other extensions"
  })
  pi.registerFlag("latitude-profile", { type: "string", description: "Base prompt: latitude (short) or default (Pi)" })
  const selection = Effect.suspend(() => select(pi.getFlag("latitude-off"), pi.getFlag("latitude-profile")))
  pi.registerCommand("latitude", {
    description: "Inspect Latitude: status, prompt or policy",
    handler: (args, ctx) => Effect.runPromise(Effect.gen(function*() {
      const choice = yield* selection
      const message = yield* lifetime.use(Effect.gen(function*() {
        const { run } = yield* Ref.get(yield* Status)
        return inspect(args, choice, { run, assets: yield* Assets })
      }))
      ctx.ui.notify(message ?? inspect(args, choice), "info")
    }))
  })
  pi.on("session_start", () => Effect.runPromise(Effect.gen(function*() {
    const choice = yield* selection
    if (choice._tag === "Enabled") return yield* lifetime.start
    yield* lifetime.shutdown
    if (choice._tag === "Invalid") return yield* new InvalidFlag({ flag: choice.flag })
    return undefined
  })))
  pi.on("session_shutdown", () => Effect.runPromise(lifetime.shutdown))
  pi.on(
    "before_agent_start",
    ({ systemPromptOptions: options }) =>
      Effect.runPromise(lifetime.use(Effect.gen(function*() {
        const assets = yield* Assets
        const status = yield* Status
        const choice = yield* selection
        if (choice._tag !== "Enabled") return yield* Ref.set(status, turnStatus("pending"))
        const base = selectBase(options, choice.profile)
        if (base === "latitude") options.customPrompt = baseText(assets.prompt, false)
        return yield* Ref.set(status, turnStatus(base))
      })))
  )
  pi.on("context_with_system", ({ messages }, ctx) =>
    Effect.runPromise(lifetime.use(Effect.gen(function*() {
      const status = yield* Status
      const assets = yield* Assets
      const sessionId = ctx.sessionManager.getSessionId()
      return yield* Ref.modify(status, ({ selected }) => {
        const plan = project(messages, sessionId, selected, assets)
        return [plan.result, { selected, run: plan.status }]
      })
    }))))
}

export default makeLatitude(Assets.layer.pipe(Layer.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer))))
