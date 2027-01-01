import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent"
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem"
import * as NodePath from "@effect/platform-node/NodePath"
import { Effect, Layer, Match, Option, Schema } from "effect"
import { Assets, type StartupError } from "./assets.ts"
import { Flag, select } from "./config.ts"
import { inspect } from "./inspection.ts"
import { makeLifetime } from "./runtime.ts"
import { beginTurn, prepareRequest, snapshot } from "./session.ts"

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

// Pi requires synchronous registration, Promise-returning event handlers and an
// in-place edit of the existing options object. Only this module runs Effects.
const register = Effect.fn("Latitude.register")(function*(pi: ExtensionAPI, assets: Layer.Layer<Assets, StartupError>) {
  const lifetime = yield* makeLifetime(assets)
  const run = Effect.runPromiseWith(yield* Effect.context())
  const selection = Effect.suspend(() => select(pi.getFlag("latitude-off"), pi.getFlag("latitude-profile")))
  const start = Effect.flatMap(selection, (choice) => Match.valueTags(choice, {
    Enabled: () => lifetime.start,
    Off: () => lifetime.shutdown,
    Invalid: ({ flag }) => Effect.andThen(lifetime.shutdown, Effect.fail(new InvalidFlag({ flag })))
  }))

  pi.registerFlag("latitude-off", {
    type: "boolean",
    description: "Disable Latitude without changing other extensions"
  })
  pi.registerFlag("latitude-profile", { type: "string", description: "Base prompt: latitude (short) or default (Pi)" })
  pi.registerCommand("latitude", {
    description: "Inspect Latitude: status, prompt or policy",
    handler: (args, ctx) => run(Effect.gen(function*() {
      const message = yield* inspect(args, yield* selection, yield* lifetime.use(snapshot))
      ctx.ui.notify(message, "info")
    }))
  })
  pi.on("session_start", () => run(start))
  pi.on("session_shutdown", () => run(lifetime.shutdown))
  pi.on("before_agent_start", ({ systemPromptOptions }) => run(Effect.gen(function*() {
    const choice = yield* selection
    const prompt = Option.flatten(yield* lifetime.use(beginTurn(systemPromptOptions, choice)))
    if (Option.isSome(prompt)) systemPromptOptions.customPrompt = prompt.value
  })))
  pi.on("context_with_system", ({ messages }, ctx) => run(Effect.gen(function*() {
    const plan = yield* lifetime.use(prepareRequest(messages, ctx.sessionManager.getSessionId()))
    return Option.getOrUndefined(Option.flatten(plan))
  })))
})

export const makeLatitude = Effect.fn("Latitude.makeLatitude")((assets: Layer.Layer<Assets, StartupError>) =>
  Effect.succeed<ExtensionFactory>((pi) => Effect.runSync(register(pi, assets)))
)

const live = Assets.layer.pipe(Layer.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer)))

export default function latitude(pi: ExtensionAPI) {
  Effect.runSync(register(pi, live))
}
