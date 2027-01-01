import {
  Array as Arr,
  Data,
  Effect,
  HashMap,
  HashSet,
  Match,
  MutableList,
  Option,
  Schema,
  String as Str,
  Tuple
} from "effect"
import { type Node, type ParamPattern, parseSync, Visitor } from "oxc-parser"

const BannedEffectProblem = Schema.Struct({ line: Schema.Int, message: Schema.String })
export type BannedEffectProblem = typeof BannedEffectProblem.Type

type Parts = ReadonlyArray<string>

const GLOBALS = HashSet.fromIterable([
  "JSON",
  "console",
  "Math",
  "Date",
  "process",
  "fetch",
  "crypto",
  "Promise",
  "setTimeout",
  "setInterval",
  "globalThis",
  "Effect",
  "require",
  "module"
])

const NATIVE_ERRORS = HashSet.fromIterable([
  "Error",
  "TypeError",
  "RangeError",
  "SyntaxError",
  "ReferenceError",
  "EvalError",
  "URIError",
  "AggregateError"
])

const BANNED_NODE = HashSet.fromIterable(["fs", "path", "child_process", "crypto", "http", "https", "timers"])

type Location = { readonly start: number }
type Syntax = Data.TaggedEnum<{
  Async: Location
  Await: Location
  Try: Location
  GeneratorTry: Location
  Extends: Location & { readonly name: string }
  Module: Location & { readonly specifier: string }
  Construct: Location & { readonly name: string }
  Access: Location & { readonly parts: Parts }
  Call: Location & { readonly parts: Parts }
}>
const Syntax = Data.taggedEnum<Syntax>()

const checkSyntax = Effect.fnUntraced(
  function*(source: string, syntax: Syntax): Effect.fn.Return<Option.Option<BannedEffectProblem>> {
    const message = Match.valueTags(syntax, {
      Async: () => Option.some("async function is banned. Use Effect.gen or Effect.fn."),
      Await: () => Option.some("await is banned. Use Effect.gen or Effect.fn."),
      Try: () => Option.some("try/catch is banned. Use Effect.try or Effect.catch."),
      GeneratorTry: () =>
        Option.some("try/catch inside an Effect generator is banned. Use Effect.try or Effect.catch."),
      Extends: ({ name }) =>
        HashSet.has(NATIVE_ERRORS, name)
          ? Option.some(`extends ${name} is banned. Use Schema.TaggedError.`)
          : Option.none(),
      Module: ({ specifier }) => {
        const bare = Str.replace(specifier, /^node:/, "")
        const name = Arr.headNonEmpty(Str.split(bare, "/"))
        return HashSet.has(BANNED_NODE, name)
          ? Option.some(`node:${name} is banned. Use the Effect module instead.`)
          : Option.none()
      },
      Construct: ({ name }) =>
        Match.value(name).pipe(
          Match.when("Promise", () => "new Promise is banned. Use Effect.promise or Effect.tryPromise."),
          Match.when("Date", () => "new Date is banned. Use DateTime."),
          Match.option
        ),
      Access: ({ parts }) =>
        parts[0] === "process" && parts[1] === "env"
          ? Option.some("process.env is banned. Use Config or the Host service.")
          : Option.none(),
      Call: ({ parts }) => {
        const called = Arr.join(parts, ".")
        if (parts[0] === "console") return Option.some("console is banned. Use Effect.log.")
        if (parts[0] === "Promise") {
          return Option.some(`${called} is banned. Use Effect constructors and concurrency combinators.`)
        }
        return Match.value(called).pipe(
          Match.whenOr("JSON.parse", "JSON.stringify", () => `${called} is banned. Use Schema.fromJsonString.`),
          Match.when("Math.random", () => "Math.random is banned. Use Random."),
          Match.when("Date.now", () => "Date.now is banned. Use Clock or DateTime."),
          Match.whenOr("setTimeout", "setInterval", () => `${called} is banned. Use Effect.sleep or Schedule.`),
          Match.when("crypto.randomUUID", () => "crypto.randomUUID is banned. Use SecureRandom."),
          Match.when("fetch", () => "fetch is banned. Use HttpClient."),
          Match.option
        )
      }
    })
    return Option.map(message, (text) => ({
      line: Arr.length(Str.split(Str.slice(source, 0, syntax.start), /\r\n?|\n|\u2028|\u2029/)),
      message: text
    }))
  }
)

interface Frame {
  readonly id: number
  readonly fn: boolean
}
type Scopes = ReadonlyArray<Frame>
interface Visit {
  readonly node: Node
  readonly scopes: Scopes
}

// Oxc invokes synchronous enter/exit callbacks. Retain only nodes relevant to
// the checks, with their lexical ancestry; no state survives this traversal.
const visit = Effect.fn("Latitude.visitEffectSyntax")((source: string, relative?: string) =>
  Effect.sync(() => {
    const parsed = parseSync(relative ?? "source.ts", source, { preserveParens: false })
    const { program, errors } = relative === undefined && Arr.isArrayNonEmpty(parsed.errors)
      ? parseSync("source.tsx", source, { preserveParens: false }) :
      parsed
    if (Arr.isArrayNonEmpty(errors)) return Option.none()
    const visits = MutableList.make<Visit>()
    const stack = MutableList.make<Frame>()
    MutableList.prepend(stack, { id: -1, fn: true })
    const note = (node: Node) => MutableList.append(visits, { node, scopes: MutableList.toArray(stack) })
    const enter = (node: Node) => {
      MutableList.prepend(stack, { id: node.start, fn: "params" in node })
      note(node)
    }
    const leave = () => MutableList.take(stack)
    new Visitor({
      FunctionDeclaration: enter,
      "FunctionDeclaration:exit": leave,
      FunctionExpression: enter,
      "FunctionExpression:exit": leave,
      ArrowFunctionExpression: enter,
      "ArrowFunctionExpression:exit": leave,
      ClassDeclaration: enter,
      "ClassDeclaration:exit": leave,
      ClassExpression: enter,
      "ClassExpression:exit": leave,
      BlockStatement: enter,
      "BlockStatement:exit": leave,
      CatchClause: enter,
      "CatchClause:exit": leave,
      StaticBlock: enter,
      "StaticBlock:exit": leave,
      SwitchStatement: enter,
      "SwitchStatement:exit": leave,
      ForStatement: enter,
      "ForStatement:exit": leave,
      ForOfStatement: enter,
      "ForOfStatement:exit": leave,
      ForInStatement: enter,
      "ForInStatement:exit": leave,
      TSModuleBlock: enter,
      "TSModuleBlock:exit": leave,
      VariableDeclaration: note,
      TSDeclareFunction: note,
      TSEnumDeclaration: note,
      TryStatement: note,
      AwaitExpression: note,
      ImportDeclaration: note,
      ExportAllDeclaration: note,
      ExportNamedDeclaration: note,
      ImportExpression: note,
      TSImportEqualsDeclaration: note,
      MemberExpression: note,
      CallExpression: note,
      NewExpression: note
    }).visit(program)
    return Option.some(MutableList.toArray(visits))
  })
)

type Origin = Data.TaggedEnum<{
  Path: { readonly name: string }
  Text: { readonly text: string }
  Generator: { readonly id: number }
  Local: {}
}>
const Origin = Data.taggedEnum<Origin>()
const local = Origin.Local()
interface Field {
  readonly key: Node
  readonly computed: boolean
}
interface Binding {
  readonly id: Node & { readonly name: string }
  readonly scopes: Scopes
  readonly target: Origin | Node
  readonly fields: ReadonlyArray<Field>
}

const bind = Effect.fnUntraced(function*(
  pattern: ParamPattern,
  scopes: Scopes,
  target: Origin | Node = local,
  fields: ReadonlyArray<Field> = []
): Effect.fn.Return<ReadonlyArray<Binding>> {
  switch (pattern.type) {
    case "Identifier":
      return [{ id: pattern, scopes, target, fields }]
    case "TSParameterProperty":
      return yield* bind(pattern.parameter, scopes)
    case "RestElement":
      return yield* bind(pattern.argument, scopes)
    case "AssignmentPattern":
      return yield* bind(pattern.left, scopes, target, fields)
    case "ArrayPattern":
      return Arr.flatten(
        yield* Effect.forEach(pattern.elements, (item) => item === null ? Effect.succeed([]) : bind(item, scopes))
      )
    default:
      return Arr.flatten(
        yield* Effect.forEach(
          pattern.properties,
          (item) =>
            item.type === "RestElement"
              ? bind(item, scopes)
              : bind(item.value, scopes, target, Arr.append(fields, item))
        )
      )
  }
})

const imported = Effect.fnUntraced(function*(specifier: string, field: string): Effect.fn.Return<Origin> {
  const module = Str.replace(specifier, /^node:/, "")
  if (module === "effect" && (field === "Effect" || field === "*")) return Origin.Path({ name: "Effect" })
  if (module !== "module" && module !== "process" && module !== "effect/Effect") return local
  const name = module === "effect/Effect" ? "Effect" : module
  return Origin.Path({ name: field === "*" || field === "default" ? name : `${name}.${field}` })
})

// Index all declarations before checking references. Even a later declaration
// shadows the global throughout its scope; type-only imports do not.
const declarations = Effect.fnUntraced(function*({ node, scopes }: Visit): Effect.fn.Return<ReadonlyArray<Binding>> {
  const outer = Arr.drop(scopes, 1)
  switch (node.type) {
    case "VariableDeclaration": {
      const scope = node.kind === "var" ? Arr.dropWhile(scopes, (frame) => !frame.fn) : scopes
      return Arr.flatten(yield* Effect.forEach(node.declarations, (part) => bind(part.id, scope, part.init ?? local)))
    }
    case "CatchClause":
      return node.param !== null ? yield* bind(node.param, scopes) : []
    case "FunctionDeclaration":
    case "FunctionExpression":
    case "ArrowFunctionExpression": {
      const name = node.id !== null
        ? yield* bind(node.id, node.type === "FunctionDeclaration" ? outer : scopes, node)
        : []
      const params = yield* Effect.forEach(node.params, (param) => bind(param, scopes))
      return Arr.appendAll(name, Arr.flatten(params))
    }
    case "ClassDeclaration":
    case "ClassExpression":
      return node.id !== null ? yield* bind(node.id, node.type === "ClassDeclaration" ? outer : scopes) : []
    case "TSDeclareFunction":
      return node.id !== null ? yield* bind(node.id, scopes) : []
    case "TSEnumDeclaration":
      return yield* bind(node.id, scopes)
    case "TSImportEqualsDeclaration":
      return yield* bind(node.id, scopes, node.moduleReference)
    case "ImportDeclaration": {
      if (node.importKind === "type") return []
      return Arr.flatten(
        yield* Effect.forEach(
          node.specifiers,
          Effect.fnUntraced(function*(item) {
            if (item.type === "ImportSpecifier" && item.importKind === "type") return []
            const field = item.type !== "ImportSpecifier" ?
              "*" :
              item.imported.type === "Identifier"
              ? item.imported.name
              : item.imported.value
            return yield* bind(item.local, scopes, yield* imported(node.source.value, field))
          })
        )
      )
    }
    default:
      return []
  }
})

interface Context {
  readonly bindings: HashMap.HashMap<string, Binding>
  readonly scopes: Scopes
  readonly seen: HashSet.HashSet<number>
}

const member = Effect.fnUntraced(function*(base: Origin, field: Field, ctx: Context): Effect.fn.Return<Origin> {
  if (base._tag !== "Path") return local
  const key = !field.computed && field.key.type === "Identifier"
    ? Origin.Text({ text: field.key.name })
    : yield* resolve(field.key, ctx)
  if (key._tag !== "Text") return local
  return Origin.Path({ name: base.name === "globalThis" ? key.text : `${base.name}.${key.text}` })
})

// Follow aliases in their declaration scope (not the caller's), stopping at
// local values, cycles and dynamic expressions we cannot prove static.
const resolve = Effect.fnUntraced(function*(node: Node | Origin, ctx: Context): Effect.fn.Return<Origin> {
  if ("_tag" in node) return node
  switch (node.type) {
    case "Identifier": {
      const found = Arr.head(
        Arr.getSomes(Arr.map(ctx.scopes, ({ id }) => HashMap.get(ctx.bindings, `${id}:${node.name}`)))
      )
      if (Option.isNone(found)) {
        return HashSet.has(GLOBALS, node.name) || HashSet.has(NATIVE_ERRORS, node.name)
          ? Origin.Path({ name: node.name })
          : local
      }
      const binding = found.value
      if (HashSet.has(ctx.seen, binding.id.start)) return local
      const next = { ...ctx, scopes: binding.scopes, seen: HashSet.add(ctx.seen, binding.id.start) }
      const base = yield* resolve(binding.target, next)
      return yield* Effect.reduce(binding.fields, () => base, (origin, field) => member(origin, field, next))
    }
    case "Literal":
      return typeof node.value === "string" ? Origin.Text({ text: node.value }) : local
    case "TemplateLiteral": {
      const text = node.quasis[0]?.value.cooked
      return Arr.isArrayEmpty(node.expressions) && typeof text === "string" ? Origin.Text({ text }) : local
    }
    case "ChainExpression":
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSNonNullExpression":
    case "TSInstantiationExpression":
    case "TSTypeAssertion":
      return yield* resolve(node.expression, ctx)
    case "SequenceExpression":
      return yield* resolve(Arr.last(node.expressions).pipe(Option.getOrElse(() => local)), ctx)
    case "MemberExpression":
      return yield* member(yield* resolve(node.object, ctx), { key: node.property, computed: node.computed }, ctx)
    case "FunctionDeclaration":
    case "FunctionExpression":
      return node.generator ? Origin.Generator({ id: node.start }) : local
    case "TSExternalModuleReference":
      return yield* imported(node.expression.value, "*")
    case "AwaitExpression":
      return yield* resolve(node.argument, ctx)
    case "ImportExpression": {
      const specifier = yield* resolve(node.source, ctx)
      return specifier._tag === "Text" ? yield* imported(specifier.text, "*") : local
    }
    case "CallExpression": {
      const callee = yield* resolve(node.callee, ctx)
      if (callee._tag !== "Path") return local
      if (callee.name === "module.createRequire") return Origin.Path({ name: "require" })
      if (callee.name === "Effect.fn" || callee.name === "Effect.fnUntraced") return callee
      if (Str.endsWith(callee.name, ".bind")) return Origin.Path({ name: Str.slice(callee.name, 0, -5) })
      if (callee.name === "require" || callee.name === "process.getBuiltinModule") {
        const specifier = yield* resolve(node.arguments[0] ?? local, ctx)
        if (specifier._tag === "Text") return yield* imported(specifier.text, "*")
      }
      return local
    }
    default:
      return local
  }
})

const syntaxFor = Effect.fnUntraced(function*(
  node: Node,
  ctx: Context,
  tries: ReadonlyArray<Visit>
): Effect.fn.Return<ReadonlyArray<Syntax>> {
  const start = node.start
  switch (node.type) {
    case "FunctionDeclaration":
    case "FunctionExpression":
    case "ArrowFunctionExpression":
      return node.async ? [Syntax.Async({ start })] : []
    case "AwaitExpression":
      return [Syntax.Await({ start })]
    case "ForOfStatement":
      return node.await ? [Syntax.Await({ start })] : []
    case "VariableDeclaration":
      return node.kind === "await using" ? [Syntax.Await({ start })] : []
    case "TryStatement":
      return [Syntax.Try({ start })]
    case "ImportDeclaration":
    case "ExportAllDeclaration":
    case "ExportNamedDeclaration":
      return node.source !== null ? [Syntax.Module({ start, specifier: node.source.value })] : []
    case "TSImportEqualsDeclaration":
      return node.moduleReference.type === "TSExternalModuleReference"
        ? [Syntax.Module({ start, specifier: node.moduleReference.expression.value })] :
        []
    case "ImportExpression": {
      const target = yield* resolve(node.source, ctx)
      return target._tag === "Text" ? [Syntax.Module({ start, specifier: target.text })] : []
    }
    case "ClassDeclaration":
    case "ClassExpression": {
      const base = yield* resolve(node.superClass ?? local, ctx)
      return base._tag === "Path" ? [Syntax.Extends({ start, name: base.name })] : []
    }
    case "Identifier":
    case "MemberExpression": {
      const value = yield* resolve(node, ctx)
      return value._tag === "Path" ? [Syntax.Access({ start, parts: Str.split(value.name, ".") })] : []
    }
    case "CallExpression":
    case "NewExpression": {
      const callee = yield* resolve(node.callee, ctx)
      if (callee._tag !== "Path") return []
      if (node.type === "NewExpression") return [Syntax.Construct({ start, name: callee.name })]
      const name = Str.replace(callee.name, /\.(?:call|apply|bind)$/, "")
      if (name === "require" || name === "module.require" || name === "process.getBuiltinModule") {
        const arg = yield* resolve(node.arguments[name === callee.name ? 0 : 1] ?? local, ctx)
        return arg._tag === "Text" ? [Syntax.Module({ start, specifier: arg.text })] : []
      }
      if (
        Arr.isReadonlyArrayNonEmpty(tries) &&
        (name === "Effect.gen" || name === "Effect.fn" || name === "Effect.fnUntraced")
      ) {
        const args = yield* Effect.forEach(node.arguments, (arg) => resolve(arg, ctx))
        return Arr.flatMap(tries, (attempt) => {
          const owner = Arr.findFirst(attempt.scopes, (frame) => frame.fn)
          return Option.isSome(owner) && Arr.some(args, (arg) => arg._tag === "Generator" && arg.id === owner.value.id)
            ? [Syntax.GeneratorTry({ start: attempt.node.start })] :
            []
        })
      }
      return [Syntax.Call({ start, parts: Str.split(name, ".") })]
    }
    default:
      return []
  }
})

export const bannedEffectProblems = Effect.fn("Latitude.bannedEffectProblems")(function*(
  source: string,
  relative?: string
): Effect.fn.Return<ReadonlyArray<BannedEffectProblem>> {
  const tree = yield* visit(source, relative)
  if (Option.isNone(tree)) return [{ line: 1, message: "Unable to parse file for banned Effect checks" }]
  const visits = tree.value
  const definitions = Arr.flatten(yield* Effect.forEach(visits, declarations))
  const bindings = HashMap.fromIterable(
    Arr.map(definitions, (item) => Tuple.make(`${item.scopes[0]?.id}:${item.id.name}`, item))
  )
  const tries = Arr.filter(visits, (visit) => visit.node.type === "TryStatement")
  const captures = Arr.flatMap(
    definitions,
    ({ id, scopes, fields, target }) =>
      Arr.isReadonlyArrayNonEmpty(fields) || ("_tag" in target && target._tag === "Path")
        ? [{ node: id, scopes }] :
        []
  )
  const syntax = yield* Effect.forEach(
    Arr.appendAll(visits, captures),
    ({ node, scopes }) => syntaxFor(node, { bindings, scopes, seen: HashSet.empty() }, tries)
  )
  const problems = yield* Effect.forEach(Arr.flatten(syntax), (item) => checkSyntax(source, item))
  return Arr.dedupe(Arr.getSomes(problems))
})
