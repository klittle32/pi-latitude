/**
 * Fails when this project enforces fewer Effect-native rules than the installed `@effect/tsgo`
 * ships. Run after every `@effect/tsgo` bump (it is part of `lint` and `verify`): a new release
 * can add a rule, and `.oxlintrc.json` picks it up through the preset while `tsconfig.json` does not.
 *
 * It checks two things:
 * - `.oxlintrc.json` extends the `effect-native.json` preset.
 * - every rule of that preset that `tsc` also knows is `"error"` under `diagnosticSeverity` of
 *   the `@effect/language-service` plugin in `tsconfig.json`.
 *
 * It prints the lines to add and changes no file.
 */
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import {
  Array as Arr,
  Console,
  Effect,
  FileSystem,
  HashMap,
  Option,
  Path,
  pipe,
  Record as Rec,
  Schema,
  String as Str,
  Tuple
} from "effect"
import { nativeRules, PRESET, ruleKey } from "./effect-rules.ts"

class RulesOutOfDate extends Schema.TaggedError<RulesOutOfDate, { readonly brand: unique symbol }>()(
  "RulesOutOfDate",
  { count: Schema.Finite }
) {}

/** The names `tsconfig.json` accepts under `diagnosticSeverity`, shipped with `@effect/tsgo`. */
const SEVERITY_SCHEMA = "node_modules/@effect/tsgo/schema.json"

const SeverityNames = Schema.fromJsonString(Schema.Struct({
  definitions: Schema.Struct({
    effectLanguageServicePluginDiagnosticSeverityDefinition: Schema.Struct({
      properties: Schema.Record(Schema.String, Schema.Unknown)
    })
  })
}))

const Tsconfig = Schema.fromJsonString(Schema.Struct({
  compilerOptions: Schema.Struct({
    plugins: Schema.Array(Schema.Struct({
      name: Schema.optional(Schema.String),
      diagnosticSeverity: Schema.optional(Schema.Record(Schema.String, Schema.Unknown))
    }))
  })
}))

const Oxlintrc = Schema.fromJsonString(Schema.Struct({ extends: Schema.optional(Schema.Array(Schema.String)) }))

const program = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const script = yield* path.fromFileUrl(new URL(import.meta.url))
  const root = path.dirname(path.dirname(script))
  const read = Effect.fn("readRuleConfig")((file: string) => fs.readFileString(path.join(root, file)))

  const rules = yield* nativeRules(root)
  const names = yield* Schema.decodeEffect(SeverityNames)(yield* read(SEVERITY_SCHEMA))
  const tsconfig = yield* Schema.decodeEffect(Tsconfig)(yield* read("tsconfig.json"))
  const oxlintrc = yield* Schema.decodeEffect(Oxlintrc)(yield* read(".oxlintrc.json"))

  const properties = names.definitions.effectLanguageServicePluginDiagnosticSeverityDefinition.properties
  const nameOf = HashMap.fromIterable(
    yield* Effect.forEach(Rec.keys(properties), (name) => Effect.map(ruleKey(name), (key) => Tuple.make(key, name)))
  )
  const severities = pipe(
    tsconfig.compilerOptions.plugins,
    Arr.filter((plugin) => plugin.name === "@effect/language-service"),
    Arr.flatMap((plugin) => Rec.toEntries(plugin.diagnosticSeverity ?? {})),
    Rec.fromEntries
  )
  const extendsPreset = Arr.some(oxlintrc.extends ?? [], Str.endsWith("oxlint-presets/effect-native.json"))
  // A rule without a tsc diagnostic of the same name is enforced by oxlint alone.
  const keys = yield* Effect.forEach(rules, ruleKey)
  const problems = pipe(
    keys,
    Arr.map((key) => HashMap.get(nameOf, key)),
    Arr.getSomes,
    Arr.filter((name) => !Option.contains(Rec.get(severities, name), "error")),
    Arr.map((name) => `tsconfig.json: add "${name}": "error" under diagnosticSeverity`),
    Arr.prependAll(extendsPreset ? [] : [`.oxlintrc.json: "extends" does not list ./${PRESET}`])
  )
  if (problems.length > 0) {
    yield* Console.error(Arr.join(problems, "\n"))
    return yield* new RulesOutOfDate({ count: problems.length })
  }
  return undefined
}).pipe(Effect.provide(NodeServices.layer))

NodeRuntime.runMain(program)
