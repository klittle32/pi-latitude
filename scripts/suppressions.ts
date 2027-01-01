import { Array as Arr, Effect, Option, Schema, String as Str } from "effect"
import { parseSync } from "oxc-parser"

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

// The parser distinguishes real comments from text in strings, regular
// expressions and template literals. Offsets are JavaScript string indices.
export const commentSpans = Effect.fn("Latitude.commentSpans")(function*(source: string, relative = "fixture.ts") {
  const { comments } = parseSync(relative, source)
  return Arr.map(comments, ({ start, value }): CommentSpan => ({
    line: Arr.length(Str.split(Str.slice(source, 0, start), "\n")),
    text: value
  }))
})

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

export const suppressionProblems = Effect.fn("suppressionProblems")(function*(source: string, relative = "fixture.ts") {
  const comments = yield* commentSpans(source, relative)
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
