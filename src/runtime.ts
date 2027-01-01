import { Effect, Layer, ManagedRuntime, Option, Ref, Semaphore } from "effect"
import type { Assets, StartupError } from "./assets.ts"
import { Status } from "./session.ts"

export { Assets, StartupError } from "./assets.ts"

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
  const use = Effect.fn("Latitude.use")(function*<A>(action: Effect.Effect<A, never, Assets | Status>) {
    const current = yield* Ref.get(active)
    if (Option.isNone(current)) return Option.none<A>()
    const context = yield* current.value.contextEffect
    return Option.some(yield* Effect.provideContext(action, context))
  }, (effect) => gate.withPermit(effect))
  return { start: gate.withPermit(start), shutdown: gate.withPermit(close), use }
})
