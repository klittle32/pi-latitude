import type { ExtensionFactory } from "@earendil-works/pi-coding-agent"
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem"
import * as NodePath from "@effect/platform-node/NodePath"
import { Effect, Layer, Ref } from "effect"
import { pending, project } from "./projection.ts"
import { baseText, selectBase } from "./prompt.ts"
import { Assets, makeLifetime, type StartupError, Status } from "./runtime.ts"

/** Pi awaits these callbacks and reports rejected, sanitized startup errors even in print mode. */
export const makeLatitude = (assets: Layer.Layer<Assets, StartupError>): ExtensionFactory => (pi) => {
  const lifetime = Effect.runSync(makeLifetime(assets))
  pi.on("session_start", () => Effect.runPromise(lifetime.start))
  pi.on("session_shutdown", () => Effect.runPromise(lifetime.shutdown))
  pi.on(
    "before_agent_start",
    ({ systemPromptOptions: options }) =>
      Effect.runPromise(lifetime.use(Effect.gen(function*() {
        const assets = yield* Assets
        const status = yield* Status
        const base = selectBase(options)
        if (base === "latitude") options.customPrompt = baseText(assets.prompt, false)
        yield* Ref.set(status, { ...pending, base })
      })))
  )
  pi.on("context_with_system", ({ messages }) =>
    Effect.runPromise(lifetime.use(Effect.gen(function*() {
      const status = yield* Status
      const { base } = yield* Ref.get(status)
      const plan = project(messages, base, yield* Assets)
      yield* Ref.set(status, plan.status)
      return plan.result
    }))))
}

export default makeLatitude(Assets.layer.pipe(Layer.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer))))
