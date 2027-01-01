import {
  Array,
  Context,
  Effect,
  FileSystem,
  Layer,
  ManagedRuntime,
  Option,
  Path,
  Ref,
  Schema,
  Semaphore,
  String
} from "effect"
import { pending, type Run } from "./projection.ts"
import { baseText, hasSingleMeter } from "./prompt.ts"

const AssetName = Schema.Literals(["latitude.md", "context-management.md"])

// Validate the policy's outline, not its prose. Only the check sees normalized lines.
const policyLines = (text: string) =>
  Array.map(String.split(String.trimEnd(text), /\r?\n(?:[ \t]*\r?\n)*/), String.trimEnd)
const prose = Schema.String.check(Schema.isPattern(/^[^#|\s]/))
const isPolicy = Schema.is(Schema.Tuple([
  Schema.Literal("# Freehand context management"),
  prose,
  Schema.Literal("| Context used | Action |"),
  Schema.Literal("| --- | --- |"),
  ...Array.map(
    ["0–50%", "50–65%", "65–75%", "75–85%", "85%+"],
    (band) =>
      Schema.String.check(Schema.isStartingWith(`| ${band} | `), Schema.isPattern(/^\| [^|]+ \| [^|\s][^|]* \|$/))
  ),
  Schema.Literal("## Cleanup order"),
  ...Array.makeBy(7, (i) => Schema.String.check(Schema.isStartingWith(`${i + 1}. `), Schema.isPattern(/^\d+\. \S/))),
  prose
]))

const decodeAsset = {
  "latitude.md": Schema.decodeEffect(Schema.String.check(
    Schema.makeFilter(hasSingleMeter),
    Schema.makeFilter((text) => /\S/.test(baseText(text, false)))
  )),
  "context-management.md": Schema.decodeEffect(
    Schema.String.check(Schema.makeFilter((text) => isPolicy(policyLines(text))))
  )
}

export class StartupError
  extends Schema.TaggedError<StartupError, { readonly brand: unique symbol }>()("StartupError", { asset: AssetName })
{
  override get message() {
    return `Latitude disabled: cannot load ${this.asset}. Reinstall Latitude and reload Pi.`
  }
}

const readAsset = Effect.fn("Latitude.readAsset")(function*(asset: typeof AssetName.Type) {
  const path = yield* Path.Path
  const fs = yield* FileSystem.FileSystem
  const file = yield* path.fromFileUrl(new URL(`../docs/reference/${asset}`, import.meta.url))
  return yield* decodeAsset[asset](yield* fs.readFileString(file))
}, (effect, asset) => Effect.mapError(effect, () => new StartupError({ asset })))

export class Assets extends Context.Service<Assets, {
  readonly prompt: string
  readonly policy: string
}>()("pi-latitude/runtime/Assets") {
  static readonly layer = Layer.effect(
    Assets,
    Effect.gen(function*() {
      const prompt = yield* readAsset("latitude.md")
      const policy = yield* readAsset("context-management.md")
      return Assets.of({ prompt, policy })
    })
  )
}

// A peer can override one request without changing the selection for the turn.
export const turnStatus = (selected: Run["base"]) => ({ selected, run: { ...pending, base: selected } })

export class Status
  extends Context.Service<Status, Ref.Ref<ReturnType<typeof turnStatus>>>()("pi-latitude/runtime/Status")
{
  static readonly layer = Layer.effect(Status, Ref.make(turnStatus("pending")))
}

// One owner per extension instance, including SDK hosts that bind the same instance again.
export const makeLifetime = Effect.fn("Latitude.makeLifetime")(function*(layer: Layer.Layer<Assets, StartupError>) {
  const active = yield* Ref.make(Option.none<ManagedRuntime.ManagedRuntime<Assets | Status, StartupError>>())
  const gate = yield* Semaphore.make(1)
  const close = Effect.uninterruptible(Effect.gen(function*() {
    const previous = yield* Ref.getAndSet(active, Option.none())
    if (Option.isSome(previous)) yield* previous.value.disposeEffect
  }))
  const start = Effect.andThen(
    close,
    Effect.uninterruptibleMask((restore) => {
      const runtime = ManagedRuntime.make(Layer.merge(layer, Status.layer))
      // Only the build wait is interruptible. Until publication, startup owns disposal.
      return restore(runtime.contextEffect).pipe(
        Effect.onError(() => runtime.disposeEffect),
        Effect.andThen(Ref.set(active, Option.some(runtime)))
      )
    })
  )
  const use = <A>(action: Effect.Effect<A, never, Assets | Status>) =>
    gate.withPermit(Effect.gen(function*() {
      const current = yield* Ref.get(active)
      if (Option.isNone(current)) return undefined
      const context = yield* current.value.contextEffect
      return yield* Effect.provideContext(action, context)
    }))
  return { start: gate.withPermit(start), shutdown: gate.withPermit(close), use }
})
