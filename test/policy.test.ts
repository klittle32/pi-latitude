import { NodeServices } from "@effect/platform-node"
import { assert, layer, vi } from "@effect/vitest"
import { Array, Effect, FileSystem, Option, String } from "effect"
import { decidePolicy, policyKey } from "../src/policy.ts"

const reference = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  return yield* fs.readFileString("docs/reference/context-management.md")
})

const project = Effect.fn("Test.project")(function*(body: string) {
  return `<project_context>\n<project_instructions path="/fixture/AGENTS.md">\n${body}\n</project_instructions>\n</project_context>`
})

layer(NodeServices.layer)("Latitude policy decision", (it) => {
  it.effect("reads only the current sections on each execution", () =>
    Effect.gen(function*() {
      const policy = yield* reference
      const read = vi.fn<() => string | null>().mockReturnValueOnce(null).mockReturnValue(policy)
      const decision = decidePolicy(policy, {
        get peer() {
          return read()
        }
      }, "")
      assert.lengthOf(read.mock.calls, 0)
      assert.strictEqual(yield* decision, "inject")
      assert.strictEqual(yield* decision, "duplicate")
    }))

  it.effect("finds complete blocks inside longer sections and opaque content without rewriting either", () =>
    Effect.gen(function*() {
      const policy = yield* reference
      const windows = String.replaceAll(policy, "\n", " \t\r\n")
      const nested = yield* project(`Keep this.\n${windows}\nAnd this.`)
      const sections = { project_context: nested }
      assert.strictEqual(yield* decidePolicy(policy, sections, ""), "duplicate")
      assert.isTrue(sections.project_context === nested)
      assert.strictEqual(
        yield* decidePolicy(windows, { addendum: `<addendum>\n${policy}\n</addendum>` }, ""),
        "duplicate"
      )
      assert.strictEqual(yield* decidePolicy(policy, {}, String.trimEnd(policy)), "duplicate")
      assert.strictEqual(
        yield* decidePolicy(policy, {}, `Before\r${String.replaceAll(policy, "\n", "\r")}After`),
        "duplicate"
      )
    }))

  it.effect("ignores partial text, inline mentions and longer titles, but not a changed or incomplete policy", () =>
    Effect.gen(function*() {
      const policy = yield* reference
      const [heading, rest] = Array.unprepend(String.split(policy, "\n"))
      const body = Array.join(rest, "\n")
      assert.strictEqual(yield* decidePolicy(policy, {}, ""), "inject")
      assert.strictEqual(
        yield* decidePolicy(policy, { project_context: yield* project(body) }, `See ${heading}`),
        "inject"
      )
      assert.strictEqual(yield* decidePolicy(policy, {}, `${heading} notes\n${body}`), "inject")
      assert.strictEqual(yield* decidePolicy(policy, { first: heading, second: body }, ""), "conflict")
      assert.strictEqual(yield* decidePolicy(policy, {}, `${String.trimEnd(policy)} changed`), "conflict")
      assert.strictEqual(
        yield* decidePolicy(policy, {}, String.replace(policy, "When Freehand", " When Freehand")),
        "conflict"
      )
    }))

  it.effect("reports nested competing headings even alongside an exact copy", () =>
    Effect.gen(function*() {
      const policy = yield* reference
      const competing = "## Freehand context management ##\nUse a different rule."
      assert.strictEqual(yield* decidePolicy(policy, { project_context: yield* project(competing) }, ""), "conflict")
      assert.strictEqual(
        yield* decidePolicy(policy, { project_context: yield* project(`${policy}\n${competing}`) }, ""),
        "conflict"
      )
      assert.strictEqual(yield* decidePolicy(policy, { peer: policy }, competing), "conflict")
      assert.strictEqual(yield* decidePolicy(policy, { peer: competing }, policy), "conflict")
    }))

  it.effect("never replaces a non-null owned key, including an empty value", () =>
    Effect.gen(function*() {
      const policy = yield* reference
      assert.strictEqual(policyKey, "latitude_policy")
      assert.strictEqual(yield* decidePolicy(policy, { [policyKey]: null }, ""), "inject")
      assert.strictEqual(yield* decidePolicy(policy, { [policyKey]: "" }, ""), "conflict")
      assert.strictEqual(yield* decidePolicy(policy, { [policyKey]: "occupied" }, policy), "conflict")
      const wrapped = `<latitude_policy>\n${policy}\n</latitude_policy>`
      assert.strictEqual(yield* decidePolicy(policy, { [policyKey]: wrapped }, ""), "duplicate")
    }))

  it.effect.each(["0–50%", "50–65%", "65–75%", "75–85%", "85%+"])(
    "requires reference threshold %s",
    (band) =>
      Effect.gen(function*() {
        const policy = yield* reference
        const changed = String.replace(policy, `| ${band} |`, "| changed |")
        assert.strictEqual(yield* decidePolicy(policy, {}, changed), "conflict")
      })
  )

  it.effect("requires every cleanup step in order", () =>
    Effect.gen(function*() {
      const policy = yield* reference
      const steps = Array.filter(String.split(policy, "\n"), (line) => Option.isSome(String.match(line, /^[1-7]\. /)))
      assert.lengthOf(steps, 7)
      const reordered = String.replace(policy, Array.join(steps, "\n"), Array.join(Array.reverse(steps), "\n"))
      assert.strictEqual(yield* decidePolicy(policy, {}, reordered), "conflict")
    }))
})
