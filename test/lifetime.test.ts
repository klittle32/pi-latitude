import { assert, describe, it } from "@effect/vitest"
import { Array, Deferred, Effect, Exit, Fiber, Layer, Number, Option, Ref } from "effect"
import { Assets, makeLifetime } from "../src/runtime.ts"

const barrier = Effect.gen(function*() {
  const entered = yield* Deferred.make<void>()
  const resume = yield* Deferred.make<void>()
  return {
    block: Effect.andThen(Deferred.succeed(entered, undefined), Deferred.await(resume)),
    entered: Deferred.await(entered),
    resume: Deferred.succeed(resume, undefined)
  }
})

const trackedLifetime = Effect.fn("trackedLifetime")(function*(options: {
  readonly initialize?: Effect.Effect<void>
  readonly release?: Effect.Effect<void>
}) {
  const builds = yield* Ref.make(0)
  const released = yield* Ref.make(Array.empty<number>())
  const assets = Layer.effect(
    Assets,
    Effect.gen(function*() {
      const id = yield* Effect.acquireRelease(
        Ref.updateAndGet(builds, Number.increment),
        (id) => Effect.andThen(options.release ?? Effect.void, Ref.update(released, Array.append(id)))
      )
      yield* options.initialize ?? Effect.void
      return Assets.of({ prompt: `build ${id}`, policy: "test" })
    })
  )
  const lifetime = yield* Effect.acquireRelease(makeLifetime(assets), (owner) => owner.shutdown)
  return {
    ...lifetime,
    released: Ref.get(released),
    prompt: lifetime.use(Effect.map(Assets, (assets) => assets.prompt))
  }
})

describe("ManagedRuntime ownership", () => {
  it.effect("disposes an interrupted build without publishing it and retries with a new owner", () =>
    Effect.gen(function*() {
      const build = yield* barrier
      const lifetime = yield* trackedLifetime({ initialize: build.block })
      const starting = yield* Effect.forkChild(lifetime.start)
      yield* build.entered
      yield* Fiber.interrupt(starting)
      assert.isTrue(Exit.hasInterrupts(yield* Fiber.await(starting)))
      assert.deepStrictEqual(yield* lifetime.released, [1])
      assert.isTrue(Option.isNone(yield* lifetime.prompt))

      yield* build.resume
      yield* lifetime.start
      assert.deepStrictEqual(yield* lifetime.prompt, Option.some("build 2"))
      assert.deepStrictEqual(yield* lifetime.released, [1])
      yield* lifetime.shutdown
      yield* lifetime.shutdown
      assert.deepStrictEqual(yield* lifetime.released, [1, 2])
    }))

  it.effect("keeps the current context alive until a blocked use finishes", () =>
    Effect.gen(function*() {
      const action = yield* barrier
      const lifetime = yield* trackedLifetime({})
      yield* lifetime.start
      const using = yield* Effect.forkChild(lifetime.use(Effect.andThen(action.block, Assets)))
      yield* action.entered
      const closing = yield* Effect.forkChild(lifetime.shutdown, { startImmediately: true })
      assert.deepStrictEqual(yield* lifetime.released, [])
      yield* action.resume
      assert.deepStrictEqual(Option.map(yield* Fiber.join(using), (assets) => assets.prompt), Option.some("build 1"))
      yield* Fiber.join(closing)
      assert.deepStrictEqual(yield* lifetime.released, [1])
      assert.isTrue(Option.isNone(yield* lifetime.prompt))
    }))

  it.effect("finishes disposal exactly once despite interruption and overlapping shutdown", () =>
    Effect.gen(function*() {
      const release = yield* barrier
      const lifetime = yield* trackedLifetime({ release: release.block })
      yield* lifetime.start
      const closing = yield* Effect.forkChild(lifetime.shutdown)
      yield* release.entered
      const interrupting = yield* Effect.forkChild(Fiber.interrupt(closing), { startImmediately: true })
      const completed = yield* Deferred.make<void>()
      const again = yield* Effect.forkChild(Effect.andThen(lifetime.shutdown, Deferred.succeed(completed, undefined)), {
        startImmediately: true
      })
      const early = yield* Deferred.isDone(completed)
      yield* release.resume
      yield* Fiber.join(interrupting)
      yield* Fiber.join(again)
      assert.isFalse(early)
      assert.isTrue(Exit.hasInterrupts(yield* Fiber.await(closing)))
      assert.deepStrictEqual(yield* lifetime.released, [1])
      assert.isTrue(Option.isNone(yield* lifetime.prompt))
    }))
})
