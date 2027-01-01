import { Array, Record, String } from "effect"

export const policyKey = "latitude_policy"
export type PolicyDecision = "inject" | "duplicate" | "conflict"

// Compare whole lines without changing the bytes used for injection.
const lines = (text: string) => Array.map(String.split(String.trimEnd(text), /\r\n?|\n/), String.trimEnd)

// A nested Markdown heading can signal a competing policy, but not an exact copy.
const sameHeading = (line: string, heading: string) => {
  const title = String.replace(line, /^ {0,3}#{1,6}[ \t]+/, "# ")
  return title === heading ||
    (String.startsWith(title, heading) && /^[ \t]+#+$/.test(String.slice(title, heading.length)))
}

export const decidePolicy = (
  policy: string,
  sections: Readonly<Record<string, string | null>>,
  content: string
): PolicyDecision => {
  const canonical = lines(policy)
  const heading = canonical[0]
  const sources: ReadonlyArray<readonly [string, string | null]> = [["", content], ...Record.toEntries(sections)]
  let duplicate = false

  // Never join different sources into a match. A conflicting heading anywhere wins,
  // even if another file or section already includes the canonical policy.
  for (const [key, source] of sources) {
    if (source === null) continue
    const input = lines(source)
    let found = false
    for (const [start, line] of input.entries()) {
      if (!sameHeading(line, heading)) continue
      if (!Array.every(canonical, (expected, offset) => input[start + offset] === expected)) return "conflict"
      found = true
    }
    if (key === policyKey && !found) return "conflict"
    duplicate ||= found
  }
  return duplicate ? "duplicate" : "inject"
}
