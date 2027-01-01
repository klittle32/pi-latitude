import type { BeforeAgentStartEvent, ContextWithSystemEvent } from "@earendil-works/pi-coding-agent"
import { Context, Effect, Layer, Option, Schema, SynchronizedRef } from "effect"
import { Assets } from "./assets.ts"
import type { Selection } from "./config.ts"
import { pending, project, Run } from "./projection.ts"
import { baseText, selectBase } from "./prompt.ts"

// Keep turn intent separate from inspection: a peer can override just one request.
const Turn = Schema.Struct({ selected: Run.fields.base, run: Run })
const initial = Turn.make({ selected: "pending", run: pending })

export class Status
  extends Context.Service<Status, SynchronizedRef.SynchronizedRef<typeof Turn.Type>>()("pi-latitude/runtime/Status")
{
  static readonly layer = Layer.effect(Status, SynchronizedRef.make(initial))
}

export const snapshot = Effect.gen(function*() {
  const { run } = yield* SynchronizedRef.get(yield* Status)
  return { run, assets: yield* Assets }
})

export const beginTurn = Effect.fn("Latitude.beginTurn")(function*(
  options: BeforeAgentStartEvent["systemPromptOptions"],
  choice: Selection
) {
  const status = yield* Status
  if (choice._tag !== "Enabled") {
    yield* SynchronizedRef.set(status, initial)
    return Option.none<string>()
  }
  const selected = yield* selectBase(options, choice.profile)
  const assets = yield* Assets
  const prompt = selected === "latitude" ? Option.some(yield* baseText(assets.prompt, false)) : Option.none<string>()
  yield* SynchronizedRef.set(status, Turn.make({ selected, run: { ...pending, base: selected } }))
  return prompt
})

export const prepareRequest = Effect.fn("Latitude.prepareRequest")(function*(
  messages: ContextWithSystemEvent["messages"],
  sessionId: string
) {
  return yield* SynchronizedRef.modifyEffect(
    yield* Status,
    ({ selected }) =>
      Effect.map(
        project(messages, sessionId, selected),
        (plan) => [plan.result, Turn.make({ selected, run: plan.status })]
      )
  )
})
