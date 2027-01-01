import { Context, Effect, FileSystem, Layer, ManagedRuntime, Option, Path, Ref, Schema, Semaphore } from "effect"

const AssetName = Schema.Literals(["latitude.md", "context-management.md"])
const decodeAsset = Schema.decodeEffect(Schema.String.check(Schema.isPattern(/\S/)))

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
  return yield* decodeAsset(yield* fs.readFileString(file))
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

// One owner per extension instance, including SDK hosts that bind the same instance again.
export const makeLifetime = Effect.fn("Latitude.makeLifetime")(function*(layer: Layer.Layer<Assets, StartupError>) {
  const active = yield* Ref.make(Option.none<ManagedRuntime.ManagedRuntime<Assets, StartupError>>())
  const gate = yield* Semaphore.make(1)
  const close = Effect.gen(function*() {
    const previous = yield* Ref.getAndSet(active, Option.none())
    if (Option.isSome(previous)) yield* previous.value.disposeEffect
  })
  const start = Effect.gen(function*() {
    yield* close
    const runtime = ManagedRuntime.make(layer)
    // ManagedRuntime caches failed builds too. Only publish a fully initialized session.
    yield* runtime.contextEffect.pipe(Effect.onError(() => runtime.disposeEffect))
    yield* Ref.set(active, Option.some(runtime))
  })
  return { start: gate.withPermit(start), shutdown: gate.withPermit(close) }
})
