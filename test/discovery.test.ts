import { discoverAndLoadExtensions } from "@earendil-works/pi-coding-agent"
import { NodeServices } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { Effect, FileSystem, Path, Schema } from "effect"

const Package = Schema.fromJsonString(Schema.Struct({
  pi: Schema.Struct({ extensions: Schema.Tuple([Schema.String]) }),
  dependencies: Schema.Struct({ effect: Schema.String })
}))
const Version = Schema.fromJsonString(Schema.Struct({ version: Schema.String }))

layer(NodeServices.layer)("Latitude package", (it) => {
  it.effect("loads the manifest entry with Pi in a disposable project and agent home", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const cwd = yield* fs.makeTempDirectoryScoped()
      const home = yield* fs.makeTempDirectoryScoped()
      const pkg = yield* Schema.decodeEffect(Package)(yield* fs.readFileString("package.json"))
      const entry = path.resolve(pkg.pi.extensions[0])
      const loaded = yield* Effect.promise(() => discoverAndLoadExtensions([entry], cwd, home))
      assert.deepStrictEqual(loaded.errors, [])
      assert.lengthOf(loaded.extensions, 1)
    }))

  it.effect("matches the Effect subtree, installed dependency and exact runtime pin", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const pkg = yield* Schema.decodeEffect(Package)(yield* fs.readFileString("package.json"))
      yield* Effect.forEach(
        [".repos/effect/packages/effect/package.json", "node_modules/effect/package.json"],
        Effect.fnUntraced(function*(file) {
          const { version } = yield* Schema.decodeEffect(Version)(yield* fs.readFileString(file))
          assert.strictEqual(version, pkg.dependencies.effect)
        }),
        { discard: true }
      )
      assert.isTrue(yield* fs.exists(".repos/effect/LLMS.md"))
    }))
})
