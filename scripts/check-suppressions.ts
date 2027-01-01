import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Array as Arr, Console, Effect, FileSystem, HashSet, Path, Schema, String as Str } from "effect"
import { bannedEffectProblems } from "./banned-effect.ts"
import { standardProblems } from "./effect-standard.ts"
import { suppressionProblems } from "./suppressions.ts"

class EffectGateFailed extends Schema.TaggedError<EffectGateFailed, { readonly brand: unique symbol }>()(
  "EffectGateFailed",
  { count: Schema.Finite }
) {}

const CODE = /\.(?:[cm]?ts|tsx|[cm]?js)$/

const SKIP = HashSet.make("node_modules", "dist", ".git", ".repos", "coverage")

type DirectoryError = Effect.Error<ReturnType<FileSystem.FileSystem["readDirectoryEntries"]>>

const walk = Effect.fn("walk")(function*(
  directory: string
): Effect.fn.Return<Array<string>, DirectoryError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const entries = yield* fs.readDirectoryEntries(directory)
  const included = Arr.filter(entries, (entry) => !HashSet.has(SKIP, entry.name))
  return Arr.flatten(
    yield* Effect.forEach(included, (entry) => {
      const full = path.join(directory, entry.name)
      if (entry.type === "Directory") return walk(full)
      return Effect.succeed(entry.type === "File" && CODE.test(entry.name) ? [full] : [])
    })
  )
})

const checkFile = Effect.fn("checkFile")(function*(root: string, file: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const relative = Arr.join(Str.split(path.relative(root, file), path.sep), "/")
  const text = yield* fs.readFileString(file)
  const checks = yield* Effect.all([
    suppressionProblems(text, relative),
    bannedEffectProblems(text, relative),
    standardProblems(relative, text)
  ])
  return Arr.map(Arr.flatten(checks), (problem) => `${relative}:${problem.line}: ${problem.message}`)
})

const program = Effect.gen(function*() {
  const path = yield* Path.Path
  const script = yield* path.fromFileUrl(new URL(import.meta.url))
  const root = path.dirname(path.dirname(script))
  const files = yield* walk(root)
  const problems = Arr.flatten(yield* Effect.forEach(files, (file) => checkFile(root, file)))
  if (problems.length > 0) {
    yield* Console.error(Arr.join(problems, "\n"))
    return yield* new EffectGateFailed({ count: problems.length })
  }
  return undefined
}).pipe(Effect.provide(NodeServices.layer))

NodeRuntime.runMain(program)
