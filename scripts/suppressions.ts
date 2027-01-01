import { Array as Arr, Effect, HashSet, Option, Schema, String as Str } from "effect"

const COMMENT_LINE_DIRECTIVE =
  /(?:^|\n)\s*(?:\*\s*)?(oxlint-disable(?:-next-line|-line)?|eslint-disable(?:-next-line|-line)?|@effect-diagnostics(?:-next-line)?|@ts-expect-error|@ts-ignore|@ts-nocheck)/g

const RULES_FORBIDDEN_INLINE = [
  "effecttsgo/",
  "no-unsafe-type-assertion",
  "no-explicit-any",
  "no-non-null-assertion",
  "no-restricted-globals",
  "no-restricted-properties"
]

const SuppressionProblem = Schema.Struct({ line: Schema.Int, message: Schema.String })
export type SuppressionProblem = typeof SuppressionProblem.Type

const CommentSpan = Schema.Struct({ line: Schema.Int, text: Schema.String })
type CommentSpan = typeof CommentSpan.Type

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

// Keep the recursive lexer and its cursors local to a single execution, not a fiber step per character.
export const commentSpans = Effect.fn("commentSpans")((source: string) => Effect.sync(() => {
  const found: Array<CommentSpan> = []
  let index = 0
  let line = 1
  let canRegex = true

  const scanCode = (stopOnBrace: boolean) => {
    let depth = 0
    while (index < source.length) {
      const char = source[index] ?? ""
      const next = source[index + 1]
      if (stopOnBrace && char === "}" && depth === 0) {
        index++
        return
      }
      if (char === "{") {
        depth++
        canRegex = true
        index++
        continue
      }
      if (char === "}") {
        depth = Math.max(0, depth - 1)
        canRegex = false
        index++
        continue
      }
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
        const startLine = line
        index += 2
        let text = ""
        while (index < source.length && source[index] !== "\n") text += source[index++]
        found.push({ line: startLine, text })
        canRegex = true
        continue
      }
      if (char === "/" && next === "*") {
        const startLine = line
        index += 2
        let text = ""
        while (index < source.length && !(source[index] === "*" && source[index + 1] === "/")) {
          if (source[index] === "\n") line++
          text += source[index++]
        }
        index = Math.min(source.length, index + 2)
        found.push({ line: startLine, text })
        canRegex = true
        continue
      }
      if (canRegex && char === "/") {
        index++
        while (index < source.length && source[index] !== "\n") {
          if (source[index] === "\\") {
            index += 2
            continue
          }
          if (source[index] === "[") {
            index++
            while (index < source.length && source[index] !== "]" && source[index] !== "\n") {
              index += source[index] === "\\" ? 2 : 1
            }
            continue
          }
          if (source[index] === "/") {
            index++
            break
          }
          index++
        }
        while (index < source.length && /[a-z]/i.test(source[index] ?? "")) index++
        canRegex = false
        continue
      }
      if (char === "\"" || char === "'") {
        const quote = char
        index++
        while (index < source.length && source[index] !== quote && source[index] !== "\n") {
          index += source[index] === "\\" ? 2 : 1
        }
        if (source[index] === quote) index++
        canRegex = false
        continue
      }
      if (char === "`") {
        index++
        while (index < source.length) {
          if (source[index] === "\\") {
            index += 2
            continue
          }
          if (source[index] === "`") {
            index++
            break
          }
          if (source[index] === "$" && source[index + 1] === "{") {
            index += 2
            scanCode(true)
            continue
          }
          if (source[index] === "\n") line++
          index++
        }
        canRegex = false
        continue
      }
      if (/[A-Za-z_$]/.test(char)) {
        let word = ""
        while (index < source.length && /[A-Za-z0-9_$]/.test(source[index] ?? "")) word += source[index++]
        canRegex = HashSet.has(REGEX_KEYWORDS, word)
        continue
      }
      if (/[0-9]/.test(char)) {
        while (index < source.length && /[0-9A-Za-z_.]/.test(source[index] ?? "")) index++
        canRegex = false
        continue
      }
      canRegex = Str.includes("([{:;,=!?+-~*%&|^<>", char)
      index++
    }
  }

  scanCode(false)
  return found
}))

const directiveProblem = Effect.fnUntraced(function*(
  line: number,
  directive: string,
  body: string
): Effect.fn.Return<Option.Option<SuppressionProblem>> {
  if (directive === "@ts-nocheck" || directive === "@ts-ignore") {
    return Option.some({ line, message: `${directive} bypasses native checking` })
  }
  if (Str.startsWith(directive, "@ts-")) {
    const reason = Str.replace(body, /^[\s:]+/, "")
    return /[A-Za-z]{3,}/.test(reason)
      ? Option.none()
      : Option.some({ line, message: `${directive} needs a reason after the directive` })
  }

  const dash = Str.indexOf(body, "--")
  const rules = Option.match(dash, {
    onNone: () => body,
    onSome: (index) => Str.slice(body, 0, index)
  })
  const namedRules = Str.trim(rules)
  const blanket = namedRules === "" || namedRules === "*" || /(^|[\s,])\*(?::[A-Za-z]+)?\b/.test(namedRules)
  if (
    blanket || Str.startsWith(directive, "@effect-") ||
    Arr.some(RULES_FORBIDDEN_INLINE, (rule) => Str.includes(rules, rule))
  ) {
    return Option.some({
      line,
      message:
        `${directive} silences an Effect-native rule. State the boundary in a scoped .oxlintrc.json override instead`
    })
  }
  return Option.exists(dash, (index) => /[A-Za-z]{3,}/.test(Str.slice(body, index + 2)))
    ? Option.none()
    : Option.some({ line, message: `${directive} needs a reason after --` })
})

export const suppressionProblems = Effect.fn("suppressionProblems")(function*(source: string) {
  const comments = yield* commentSpans(source)
  const problems = yield* Effect.forEach(
    comments,
    ({ line, text }) =>
      Effect.forEach(
        Str.matchAll(text, COMMENT_LINE_DIRECTIVE),
        (match) => directiveProblem(line, match[1] ?? "", Str.slice(text, (match.index ?? 0) + match[0].length))
      )
  )
  return Arr.getSomes(Arr.flatten(problems))
})
