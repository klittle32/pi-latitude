import { Array, Effect, Option, Predicate, Record, Schema, String, Tuple } from "effect"

export const policyKey = "latitude_policy"
export const PolicyDecision = Schema.Literals(["inject", "duplicate", "conflict"])
export type PolicyDecision = typeof PolicyDecision.Type

// Compare whole lines without changing the bytes used for injection.
const lines = Effect.fnUntraced(function*(text: string) {
  return Array.map(String.split(String.trimEnd(text), /\r\n?|\n/), String.trimEnd)
})

const decideSource = Effect.fnUntraced(function*(
  canonical: Array.NonEmptyReadonlyArray<string>,
  key: string,
  source: string
): Effect.fn.Return<PolicyDecision> {
  const heading = Array.headNonEmpty(canonical)
  const input = yield* lines(source)
  const decision = Array.reduce<string, PolicyDecision>(input, "inject", (previous, line, start) => {
    if (previous === "conflict") return previous
    // A nested Markdown heading can signal a competing policy, but not an exact copy.
    const title = String.replace(line, /^ {0,3}#{1,6}[ \t]+/, "# ")
    const sameHeading = title === heading || (String.startsWith(title, heading) &&
      Option.isSome(String.match(String.slice(title, String.length(heading)), /^[ \t]+#+$/)))
    if (!sameHeading) return previous
    const exact = Array.every(
      canonical,
      (expected, offset) => Option.contains(Array.get(input, start + offset), expected)
    )
    return exact ? "duplicate" : "conflict"
  })
  return key === policyKey && decision === "inject" ? "conflict" : decision
})

export const decidePolicy = Effect.fn("Latitude.decidePolicy")(function*(
  policy: string,
  sections: Readonly<Record<string, string | null>>,
  content: string
): Effect.fn.Return<PolicyDecision> {
  const canonical = yield* lines(policy)
  const active = Record.filter(sections, Predicate.isNotNull)
  const sources = Array.prepend(Record.toEntries(active), Tuple.make("", content))

  // Never join sources into a match. A conflict anywhere wins over an exact copy.
  return yield* Effect.reduce(sources, (): PolicyDecision => "inject", (previous, [key, source]) => {
    if (previous === "conflict") return Effect.succeed(previous)
    return Effect.map(decideSource(canonical, key, source), (next) => next === "inject" ? previous : next)
  })
})
