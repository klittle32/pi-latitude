import { Array as Arr, Data, Effect, HashSet, Match, Option, pipe, Schema, String as Str } from "effect"

const BannedEffectProblem = Schema.Struct({ line: Schema.Int, message: Schema.String })
export type BannedEffectProblem = typeof BannedEffectProblem.Type

type Parts = ReadonlyArray<string>

type Denotation = Data.TaggedEnum<{
  Path: { readonly parts: Parts }
  RequireFactory: {}
  Requirer: {}
}>

interface Value {
  readonly denoted?: Denotation
  readonly tryLine?: number
  readonly line?: number
}

interface Token {
  readonly kind: "id" | "str" | "num" | "op" | "eof"
  readonly text: string
  readonly line: number
}

interface FunctionInfo {
  tryLine?: number
}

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
  "Effect"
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

const REGEX_KEYWORDS = HashSet.fromIterable([
  "return",
  "throw",
  "case",
  "void",
  "typeof",
  "delete",
  "await",
  "yield",
  "else",
  "do",
  "in",
  "of",
  "instanceof"
])

type Location = { readonly line: number }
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

const checkSyntax = Effect.fnUntraced(function*(syntax: Syntax): Effect.fn.Return<Option.Option<BannedEffectProblem>> {
  const message = Match.valueTags(syntax, {
    Async: () => Option.some("async function is banned. Use Effect.gen or Effect.fn."),
    Await: () => Option.some("await is banned. Use Effect.gen or Effect.fn."),
    Try: () => Option.some("try/catch is banned. Use Effect.try or Effect.catch."),
    GeneratorTry: () => Option.some("try/catch inside an Effect generator is banned. Use Effect.try or Effect.catch."),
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
  return Option.map(message, (text) => ({ line: syntax.line, message: text }))
})

const empty: Value = {}

// These passes advance interdependent cursors. Keep them synchronous and local to one
// execution; only resolved syntax, not mutable parser state, reaches the diagnostic rules.
const tokenize = Effect.fn("tokenize")((source: string) => Effect.sync(() => {
  const tokens: Array<Token> = []
  let index = 0
  let line = 1
  let canRegex = true
  const push = (kind: Token["kind"], text: string, tokenLine: number) => {
    tokens.push({ kind, text, line: tokenLine })
  }
  while (index < source.length) {
    const char = source[index] ?? ""
    const next = source[index + 1]
    if (char === "\n") {
      line++
      canRegex = true
      index++
      continue
    }
    if (char === " " || char === "\t" || char === "\r") {
      index++
      continue
    }
    if (char === "/" && next === "/") {
      while (index < source.length && source[index] !== "\n") index++
      canRegex = true
      continue
    }
    if (char === "/" && next === "*") {
      index += 2
      while (index < source.length && !(source[index] === "*" && source[index + 1] === "/")) {
        if (source[index] === "\n") line++
        index++
      }
      index = Math.min(source.length, index + 2)
      canRegex = true
      continue
    }
    if (canRegex && char === "/" && next !== "/" && next !== "*") {
      const start = line
      index++
      let text = ""
      while (index < source.length && source[index] !== "\n") {
        if (source[index] === "\\") {
          text += source[index++] ?? ""
          text += source[index++] ?? ""
          continue
        }
        if (source[index] === "[") {
          while (index < source.length && source[index] !== "]" && source[index] !== "\n") {
            text += source[index++]
            if (source[index - 1] === "\\") text += source[index++] ?? ""
          }
          continue
        }
        if (source[index] === "/") {
          index++
          break
        }
        text += source[index++]
      }
      while (index < source.length && /[a-z]/i.test(source[index] ?? "")) index++
      push("op", `/${text}/`, start)
      canRegex = false
      continue
    }
    if (char === "\"" || char === "'") {
      const quote = char
      const start = line
      index++
      let text = ""
      while (index < source.length && source[index] !== quote && source[index] !== "\n") {
        if (source[index] === "\\") {
          index++
          text += source[index++] ?? ""
          continue
        }
        text += source[index++]
      }
      if (source[index] === quote) index++
      push("str", text, start)
      canRegex = false
      continue
    }
    if (char === "`") {
      const start = line
      index++
      let text = ""
      while (index < source.length && source[index] !== "`") {
        if (source[index] === "\\") {
          index++
          text += source[index++] ?? ""
          continue
        }
        if (source[index] === "$" && source[index + 1] === "{") break
        if (source[index] === "\n") line++
        text += source[index++]
      }
      if (source[index] === "`") index++
      push("str", text, start)
      canRegex = false
      continue
    }
    if (/[A-Za-z_$]/.test(char)) {
      const start = line
      let text = ""
      while (index < source.length && /[A-Za-z0-9_$]/.test(source[index] ?? "")) text += source[index++]
      push("id", text, start)
      canRegex = HashSet.has(REGEX_KEYWORDS, text)
      continue
    }
    if (/[0-9]/.test(char)) {
      const start = line
      let text = ""
      while (index < source.length && /[0-9A-Za-z_.]/.test(source[index] ?? "")) text += source[index++]
      push("num", text, start)
      canRegex = false
      continue
    }
    const start = line
    const two = char + (next ?? "")
    const three = two + (source[index + 2] ?? "")
    const op = pipe(
      ["===", "!==", "...", "=>", "??", "?.", "&&", "||", "==", "!=", "<=", ">=", "++", "--", "**"],
      Arr.findFirst((item) => Str.startsWith(three, item)),
      Option.getOrElse(() => char)
    )
    push("op", op, start)
    index += op.length
    canRegex = Str.includes("([{:;,=!?+-~*%&|^<>", char)
  }
  tokens.push({ kind: "eof", text: "", line })
  return tokens
}))

const scan = Effect.fn("scan")((tokens: ReadonlyArray<Token>) => Effect.sync(() => {
  class Scope {
    readonly bindings = new Map<string, Denotation>()
    readonly functions = new Map<string, FunctionInfo>()
    readonly parent: Scope | undefined
    constructor(parent?: Scope) {
      this.parent = parent
    }

    lookup(name: string): Denotation | undefined {
      return this.bindings.get(name) ?? this.parent?.lookup(name)
    }

    lookupFunction(name: string): FunctionInfo | undefined {
      return this.functions.get(name) ?? this.parent?.lookupFunction(name)
    }
  }

  const normalize = (parts: Parts): Parts =>
    parts[0] === "globalThis" && parts.length > 1 ? normalize(Arr.drop(parts, 1)) : parts

  const found: Array<Syntax> = []
  let cursor = 0

  const eof: Token = { kind: "eof", text: "", line: tokens[tokens.length - 1]?.line ?? 1 }
  const peek = () => tokens[cursor] ?? eof
  const at = (text: string) => peek().text === text && peek().kind !== "eof"
  const eat = (text?: string) => {
    const token = peek()
    if (text === undefined || token.text === text) cursor++
    return token
  }

  const note = (value: Value, line: number) => {
    if (value.denoted?._tag === "Path" && value.denoted.parts[0] !== "opaque") {
      found.push(Syntax.Access({ line, parts: value.denoted.parts }))
    }
  }

  const extend = (value: Value, name: string): Value => {
    if (value.denoted?._tag === "Path") {
      return { denoted: { _tag: "Path", parts: normalize([...value.denoted.parts, name]) } }
    }
    return empty
  }

  const skipType = () => {
    let depth = 0
    while (peek().kind !== "eof") {
      const token = peek()
      if (
        (token.text === ")" || token.text === "," || token.text === "=" || token.text === "{" || token.text === "=>") &&
        depth === 0
      ) return
      if (token.text === "(" || token.text === "<" || token.text === "{" || token.text === "[") depth++
      else if (token.text === ")" || token.text === ">" || token.text === "}" || token.text === "]") {
        depth = Math.max(0, depth - 1)
      }
      cursor++
    }
  }

  const skipBalanced = (open: string, close: string) => {
    if (!at(open)) return
    let depth = 0
    while (peek().kind !== "eof") {
      const token = eat()
      if (token.text === open) depth++
      else if (token.text === close && --depth === 0) return
    }
  }

  const parseExpression = (scope: Scope): Value => {
    if (peek().kind === "id" && at("async")) {
      found.push(Syntax.Async({ line: peek().line }))
      eat("async")
    }
    if (peek().kind === "id" && at("await")) eat("await")
    if (at("new")) {
      const line = eat("new").line
      const constructed = parsePostfix(scope, parsePrimary(scope), true)
      if (at("(")) skipBalanced("(", ")")
      if (constructed.denoted?._tag === "Path") {
        found.push(Syntax.Construct({ line, name: Arr.join(constructed.denoted.parts, ".") }))
      }
      return empty
    }
    let value = parsePostfix(scope, parsePrimary(scope))
    while (isContinuation(peek().text)) {
      if (at("as") || at("satisfies")) {
        eat()
        skipType()
        continue
      }
      if (at("?")) {
        eat("?")
        parseExpression(scope)
        if (at(":")) {
          eat(":")
          value = parseExpression(scope)
        }
        continue
      }
      const before = cursor
      eat()
      value = parseExpression(scope)
      if (cursor === before) break
    }
    return value
  }

  const isContinuation = (text: string) =>
    [
      "+",
      "-",
      "*",
      "/",
      "%",
      "==",
      "===",
      "!=",
      "!==",
      "<",
      ">",
      "<=",
      ">=",
      "&&",
      "||",
      "??",
      "=",
      "+=",
      "as",
      "satisfies",
      "?"
    ].includes(text)

  const parsePrimary = (scope: Scope): Value => {
    const token = peek()
    if (token.kind === "id" && token.text === "import") {
      eat()
      return { denoted: { _tag: "Path", parts: ["import"] }, line: token.line }
    }
    if (token.kind === "id" && token.text === "function") return parseFunction(scope, true)
    if (token.kind === "id" && token.text === "class") return parseClass(scope)
    if (at("(")) {
      eat("(")
      if (at(")") || peek().kind === "id") {
        const saved = cursor
        const maybeArrow = lookAheadArrow()
        cursor = saved
        if (maybeArrow) return parseArrow(scope)
      }
      const value = parseExpression(scope)
      if (at(")")) eat(")")
      return value
    }
    if (at("{")) return parseObject(scope)
    if (at("[")) {
      skipBalanced("[", "]")
      return empty
    }
    if (at("...")) {
      eat("...")
      const value = parseExpression(scope)
      note(value, token.line)
      return empty
    }
    if (token.kind === "id") {
      eat()
      const found = scope.lookup(token.text)
      const tryLine = scope.lookupFunction(token.text)?.tryLine
      if (found !== undefined) {
        return tryLine === undefined
          ? { denoted: found, line: token.line }
          : { denoted: found, tryLine, line: token.line }
      }
      if (HashSet.has(GLOBALS, token.text)) {
        return { denoted: { _tag: "Path", parts: [token.text] }, line: token.line }
      }
      return tryLine === undefined
        ? { line: token.line }
        : { tryLine, line: token.line }
    }
    if (token.kind === "str" || token.kind === "num" || token.kind === "op") eat()
    return empty
  }

  const lookAheadArrow = () => {
    let depth = 0
    let seenParen = false
    for (let index = cursor; index < tokens.length; index++) {
      const token = tokens[index] ?? eof
      if (token.text === "(") {
        depth++
        seenParen = true
      } else if (token.text === ")") depth--
      else if (token.text === "=>" && depth === 0 && seenParen) return true
      else if ((token.text === ";" || token.text === "{" || token.text === "=") && depth === 0) return false
      if (depth < 0) return false
    }
    return false
  }

  const parseArrow = (scope: Scope): Value => {
    parseParameters(scope)
    if (at(":")) {
      eat(":")
      skipType()
    }
    if (at("=>")) eat("=>")
    if (at("{")) {
      parseBlock(new Scope(scope), false)
      return empty
    }
    return parseExpression(scope)
  }

  const parsePostfix = (scope: Scope, receiver: Value, stopBeforeCall = false): Value => {
    let value = receiver
    while (peek().kind !== "eof") {
      if (at("(") && !stopBeforeCall) {
        const line = peek().line
        eat("(")
        const args: Array<Value> = []
        while (!at(")") && peek().kind !== "eof") {
          args.push(parseExpression(scope))
          if (at(",")) eat(",")
          else break
        }
        if (at(")")) eat(")")
        noteCall(value, args, line)
        const result = callResult(value, line)
        const tryLine = pipe(
          args,
          Arr.findFirst((arg) => arg.tryLine !== undefined),
          Option.getOrUndefined
        )?.tryLine
        value = tryLine === undefined ? result : { ...result, tryLine }
        continue
      }
      if (at(".") || at("?.")) {
        eat()
        const name = peek().kind === "id" ? eat().text : ""
        value = { ...extend(value, name), line: peek().line }
        continue
      }
      if (at("[")) {
        const line = peek().line
        eat("[")
        const name = peek().kind === "str" ? eat().text : ""
        if (name === "") parseExpression(scope)
        if (at("]")) eat("]")
        if (name !== "") value = { ...extend(value, name), line }
        continue
      }
      if (at("<") && value.denoted?._tag === "Path") {
        eat("<")
        skipType()
        continue
      }
      break
    }
    note(value, value.line ?? peek().line)
    return value
  }

  const callResult = (callee: Value, line: number): Value => {
    if (callee.denoted?._tag === "RequireFactory") return { denoted: { _tag: "Requirer" }, line }
    if (callee.denoted?._tag === "Path") {
      const called = Arr.join(callee.denoted.parts, ".")
      if (called === "Effect.fn" || called === "Effect.fnUntraced") {
        return { denoted: { _tag: "Path", parts: ["Effect", "fn", "call"] }, line }
      }
    }
    return empty
  }

  const noteCall = (callee: Value, args: ReadonlyArray<Value>, line: number) => {
    const denoted = callee.denoted
    const called = denoted?._tag === "Path" ? Arr.join(denoted.parts, ".") : ""
    if (denoted?._tag === "Path" && denoted.parts[0] !== "opaque") {
      found.push(Syntax.Call({ line, parts: denoted.parts }))
    }
    if (denoted?._tag === "Requirer" || called === "import" || called === "process.getBuiltinModule") {
      const specifier = lastString(line)
      if (specifier !== undefined) found.push(Syntax.Module({ line, specifier }))
    }
    if (
      called === "Effect.gen" || called === "Effect.fn" || called === "Effect.fnUntraced" || called === "Effect.fn.call"
    ) {
      for (const arg of args) {
        if (arg.tryLine !== undefined) found.push(Syntax.GeneratorTry({ line: arg.tryLine }))
      }
    }
  }

  const lastString = (line: number) => {
    for (let index = cursor - 1; index >= 0; index--) {
      const token = tokens[index] ?? eof
      if (token.line < line - 2) return undefined
      if (token.kind === "str") return token.text
    }
    return undefined
  }

  const parseObject = (scope: Scope): Value => {
    eat("{")
    while (!at("}") && peek().kind !== "eof") {
      if (at("...")) {
        eat("...")
        const value = parseExpression(scope)
        note(value, peek().line)
      } else if (peek().kind === "id" || peek().kind === "str") {
        eat()
        if (at(":")) {
          eat(":")
          parseExpression(scope)
        }
      } else eat()
      if (at(",")) eat(",")
    }
    if (at("}")) eat("}")
    return empty
  }

  const parseParameters = (scope: Scope) => {
    if (!at("(")) return
    eat("(")
    while (!at(")") && peek().kind !== "eof") {
      if (at("...")) eat("...")
      if (peek().kind === "id") scope.bindings.set(eat().text, { _tag: "Path", parts: ["opaque"] })
      if (at(":")) {
        eat(":")
        skipType()
      }
      if (at("=")) {
        eat("=")
        parseExpression(scope)
      }
      if (at(",")) eat(",")
      else break
    }
    if (at(")")) eat(")")
  }

  const parseBlock = (scope: Scope, generator: boolean, info?: FunctionInfo) => {
    if (!at("{")) return
    eat("{")
    const inner = new Scope(scope)
    while (!at("}") && peek().kind !== "eof") {
      if (generator && at("try") && info !== undefined && info.tryLine === undefined) info.tryLine = peek().line
      parseStatement(inner, generator)
    }
    if (at("}")) eat("}")
  }

  const parseFunction = (scope: Scope, expression: boolean): Value => {
    const line = peek().line
    if (at("async")) {
      found.push(Syntax.Async({ line }))
      eat("async")
    }
    if (at("function")) eat("function")
    const generator = at("*")
    if (generator) eat("*")
    let name: string | undefined
    if (!expression && peek().kind === "id") name = eat().text
    else if (expression && peek().kind === "id" && !at("(")) name = eat().text
    const info: FunctionInfo = {}
    if (name !== undefined) scope.functions.set(name, info)
    const inner = new Scope(scope)
    parseParameters(inner)
    if (at(":")) {
      eat(":")
      skipType()
    }
    parseBlock(inner, generator, info)
    return generator && info.tryLine !== undefined
      ? { tryLine: info.tryLine, line }
      : { line }
  }

  const parseClass = (scope: Scope): Value => {
    eat("class")
    if (peek().kind === "id") eat()
    if (at("extends")) {
      eat("extends")
      const line = peek().line
      const name = peek().kind === "id" ? eat().text : ""
      const local = scope.lookup(name)
      if (local === undefined) found.push(Syntax.Extends({ line, name }))
    }
    if (at("{")) parseBlock(new Scope(scope), false)
    return empty
  }

  const parseBinding = (scope: Scope) => {
    if (at("{")) {
      const fields: Array<{ local: string; prop: string }> = []
      eat("{")
      while (!at("}") && peek().kind !== "eof") {
        if (peek().kind === "id") {
          const prop = eat().text
          const local = at(":") ? (eat(":"), peek().kind === "id" ? eat().text : prop) : prop
          fields.push({ local, prop })
        } else eat()
        if (at(",")) eat(",")
      }
      if (at("}")) eat("}")
      if (at("=")) eat("=")
      const init = parseExpression(scope)
      for (const field of fields) {
        if (init.denoted?._tag === "Path") {
          scope.bindings.set(field.local, { _tag: "Path", parts: normalize([...init.denoted.parts, field.prop]) })
        }
      }
      return
    }
    if (peek().kind !== "id") return
    const name = eat().text
    if (at(":")) {
      eat(":")
      skipType()
    }
    if (!at("=")) {
      scope.bindings.set(name, { _tag: "Path", parts: ["opaque"] })
      return
    }
    eat("=")
    const init = parseExpression(scope)
    if (init.denoted !== undefined) scope.bindings.set(name, init.denoted)
    else scope.bindings.set(name, { _tag: "Path", parts: ["opaque"] })
  }

  const parseStatement = (scope: Scope, generator: boolean) => {
    if (at("async") && (tokens[cursor + 1]?.text === "function" || tokens[cursor + 1]?.text === "(")) {
      found.push(Syntax.Async({ line: peek().line }))
      eat("async")
    }
    if (at("import")) {
      parseImport(scope)
      return
    }
    if (at("export")) {
      eat("export")
      if (at("default")) eat("default")
      if (at("type")) eat("type")
      if (at("*")) {
        while (!at("from") && !at(";") && peek().kind !== "eof") eat()
      }
      if (at("{")) {
        skipBalanced("{", "}")
        if (at("from")) {
          eat("from")
          if (peek().kind === "str") found.push(Syntax.Module({ line: peek().line, specifier: eat().text }))
        }
        if (at(";")) eat(";")
        return
      }
    }
    if (at("function") || (at("async") && tokens[cursor + 1]?.text === "function")) {
      parseFunction(scope, false)
      return
    }
    if (at("class")) {
      parseClass(scope)
      return
    }
    if (at("const") || at("let") || at("var")) {
      eat()
      parseBinding(scope)
      if (at(";")) eat(";")
      return
    }
    if (at("try")) {
      found.push(Syntax.Try({ line: peek().line }))
      eat("try")
      parseBlock(scope, false)
      if (at("catch")) {
        eat("catch")
        if (at("(")) skipBalanced("(", ")")
        parseBlock(scope, false)
      }
      if (at("finally")) {
        eat("finally")
        parseBlock(scope, false)
      }
      return
    }
    if (at("if") || at("while") || at("for") || at("switch") || at("catch")) {
      eat()
      if (at("(")) skipBalanced("(", ")")
      if (at("{")) parseBlock(scope, generator)
      else parseStatement(scope, generator)
      if (at("else")) {
        eat("else")
        parseStatement(scope, generator)
      }
      return
    }
    if (at("return") || at("throw") || at("yield")) {
      eat()
      if (at("*")) eat("*")
      if (!at(";") && !at("}")) parseExpression(scope)
      if (at(";")) eat(";")
      return
    }
    if (at("{")) {
      parseBlock(scope, generator)
      return
    }
    if (at(";")) {
      eat(";")
      return
    }
    parseExpression(scope)
    if (at(";")) eat(";")
  }

  const parseImport = (scope: Scope) => {
    const line = eat("import").line
    if (at("type")) eat("type")
    if (peek().kind === "str") {
      found.push(Syntax.Module({ line, specifier: eat().text }))
      if (at(";")) eat(";")
      return
    }
    const names: Array<{ local: string; imported: string }> = []
    if (at("*")) {
      eat("*")
      if (at("as") && tokens[cursor + 1]?.kind === "id") {
        eat("as")
        names.push({ local: eat().text, imported: "*" })
      }
    } else if (at("{")) {
      eat("{")
      while (!at("}") && peek().kind !== "eof") {
        if (at("type")) eat("type")
        if (peek().kind === "id") {
          const imported = eat().text
          const local = at("as") ? (eat("as"), eat().text) : imported
          names.push({ local, imported })
        } else eat()
        if (at(",")) eat(",")
      }
      if (at("}")) eat("}")
    } else if (peek().kind === "id") names.push({ local: eat().text, imported: "default" })
    if (at(",")) {
      eat(",")
      if (at("{")) skipBalanced("{", "}")
      else if (at("*")) {
        eat("*")
        if (at("as")) {
          eat("as")
          eat()
        }
      }
    }
    if (at("from")) eat("from")
    const specifier = peek().kind === "str" ? eat().text : ""
    found.push(Syntax.Module({ line, specifier }))
    for (const binding of names) {
      if ((specifier === "node:module" || specifier === "module") && binding.imported === "createRequire") {
        scope.bindings.set(binding.local, { _tag: "RequireFactory" })
      } else if ((specifier === "node:process" || specifier === "process") && binding.imported === "env") {
        scope.bindings.set(binding.local, { _tag: "Path", parts: ["process", "env"] })
      } else if (specifier === "effect" && (binding.imported === "Effect" || binding.imported === "*")) {
        scope.bindings.set(binding.local, { _tag: "Path", parts: ["Effect"] })
      }
    }
    if (at(";")) eat(";")
  }

  const root = new Scope()
  for (const [index, token] of tokens.entries()) {
    if (token.kind !== "id" || token.text !== "await") continue
    const previous = tokens[index - 1]?.text
    if (previous !== "." && previous !== "?." && tokens[index + 1]?.text !== ":") {
      found.push(Syntax.Await({ line: token.line }))
    }
  }
  while (peek().kind !== "eof") parseStatement(root, false)
  return found
}))

export const bannedEffectProblems = Effect.fn("bannedEffectProblems")(function*(source: string) {
  const syntax = yield* scan(yield* tokenize(source))
  const problems = yield* Effect.forEach(syntax, checkSyntax)
  return Arr.dedupe(Arr.getSomes(problems))
})
