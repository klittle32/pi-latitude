import { DefaultPackageManager } from "@earendil-works/pi-coding-agent"
import { NodeServices } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { Array, Config, Effect, FileSystem, MutableRef, Path, String as Str } from "effect"
import { openRecording } from "./recording.ts"

// Opt in with pnpm smoke:install. npm may fetch public dependencies for both arms.
// Git clones the exact local commit through Pi's Git installer, never a moving branch.
layer(NodeServices.layer)("Pi installation outside the checkout", (it) => {
  it.effect.each(["packed", "git"])("%s", (arm) => Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const archive = yield* Config.String("LATITUDE_ARCHIVE")
    // The isolated pool redirects this URL to the local checkout for Git only.
    // The Git pseudo-URL cannot fall back to a remote if rewriting ever breaks.
    const source = arm === "packed" ? `npm:pi-latitude@file:${archive}` : "git:smoke.invalid/fixture/latitude"
    const fixture = yield* openRecording({ installSource: source })
    const { session, cwd, agentDir } = fixture
    const runner = session.extensionRunner
    const paths = runner.getExtensionPaths()
    assert.lengthOf(paths, 1)
    const installed = yield* Effect.fromOption(Array.head(paths))
    const actual = yield* fs.realPath(installed)
    assert.isTrue(Str.startsWith(actual, (yield* fs.realPath(agentDir)) + path.sep))
    assert.isTrue(runner.getCommand("latitude") !== undefined)
    assert.isTrue(runner.getFlags().has("latitude-profile") && runner.getFlags().has("latitude-off"))
    const pkg = path.resolve(path.dirname(installed), "..")
    yield* Effect.forEach(
      ["latitude.md", "context-management.md"],
      Effect.fnUntraced(function*(name) {
        const asset = path.join("docs", "reference", name)
        assert.isTrue((yield* fs.readFileString(path.join(pkg, asset))) === (yield* fs.readFileString(asset)))
      }),
      { discard: true }
    )
    const modules = arm === "packed" ? path.dirname(pkg) : path.join(pkg, "node_modules")
    assert.isTrue(yield* fs.exists(path.join(modules, "effect")))
    yield* Effect.forEach(
      ["pi-freehand-memory", "@earendil-works/pi-coding-agent", "@earendil-works/pi-ai", "vitest"],
      Effect.fnUntraced(function*(name) {
        assert.isFalse(yield* fs.exists(path.join(modules, name)))
        assert.isFalse(yield* fs.exists(path.join(pkg, "node_modules", name)))
      }),
      { discard: true }
    )
    const result = yield* fixture.prompt("Synthetic install check")
    const notice = MutableRef.make("")
    runner.setUIContext({ ...runner.getUIContext(), notify: (text) => MutableRef.set(notice, text) }, "tui")
    yield* fixture.inPiHome("installed command", () => session.prompt("/latitude prompt"))
    assert.isTrue(MutableRef.get(notice) !== "" && MutableRef.get(notice) === result.sections.preamble)
    assert.isTrue(Str.includes(MutableRef.get(notice), "You own your working context."))
    assert.isFalse(Str.includes(MutableRef.get(notice), "The resource meter reports"))
    const manager = new DefaultPackageManager({
      cwd,
      agentDir,
      settingsManager: session.settingsManager,
      commandOutput: "capture"
    })
    assert.isTrue(yield* fixture.inPiHome("remove", () => manager.removeAndPersist(source)))
    yield* fixture.inPiHome("persist removal", () => session.settingsManager.flush())
    assert.isFalse(yield* fs.exists(installed))
    assert.isEmpty(yield* fs.readDirectory(cwd))
  }), 180_000)
})
