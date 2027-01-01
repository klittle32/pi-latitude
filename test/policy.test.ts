import { NodeServices } from "@effect/platform-node"
import { assert, layer } from "@effect/vitest"
import { Array, Effect, FileSystem, String } from "effect"
import { decidePolicy, policyKey } from "../src/policy.ts"

const reference = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  return yield* fs.readFileString("docs/reference/context-management.md")
})

const project = (body: string) =>
  `<project_context>\n<project_instructions path="/fixture/AGENTS.md">\n${body}\n</project_instructions>\n</project_context>`

layer(NodeServices.layer)("Latitude policy decision", (it) => {
  it.effect("finds complete blocks inside longer sections and opaque content without rewriting either", () =>
    Effect.gen(function*() {
      const policy = yield* reference
      const windows = String.replaceAll(policy, "\n", " \t\r\n")
      const nested = project(`Keep this.\n${windows}\nAnd this.`)
      const sections = { project_context: nested }
      assert.strictEqual(decidePolicy(policy, sections, ""), "duplicate")
      assert.isTrue(sections.project_context === nested)
      assert.strictEqual(decidePolicy(windows, { addendum: `<addendum>\n${policy}\n</addendum>` }, ""), "duplicate")
      assert.strictEqual(decidePolicy(policy, {}, String.trimEnd(policy)), "duplicate")
      assert.strictEqual(decidePolicy(policy, {}, `Before\r${String.replaceAll(policy, "\n", "\r")}After`), "duplicate")
    }))

  it.effect("ignores partial text, inline mentions and longer titles, but not a changed or incomplete policy", () =>
    Effect.gen(function*() {
      const policy = yield* reference
      const [heading, rest] = Array.unprepend(String.split(policy, "\n"))
      const body = Array.join(rest, "\n")
      assert.strictEqual(decidePolicy(policy, {}, ""), "inject")
      assert.strictEqual(decidePolicy(policy, { project_context: project(body) }, `See ${heading}`), "inject")
      assert.strictEqual(decidePolicy(policy, {}, `${heading} notes\n${body}`), "inject")
      assert.strictEqual(decidePolicy(policy, { first: heading, second: body }, ""), "conflict")
      assert.strictEqual(decidePolicy(policy, {}, `${String.trimEnd(policy)} changed`), "conflict")
      assert.strictEqual(
        decidePolicy(policy, {}, String.replace(policy, "When Freehand", " When Freehand")),
        "conflict"
      )
    }))

  it.effect("reports nested competing headings even alongside an exact copy", () =>
    Effect.gen(function*() {
      const policy = yield* reference
      const competing = "## Freehand context management ##\nUse a different rule."
      assert.strictEqual(decidePolicy(policy, { project_context: project(competing) }, ""), "conflict")
      assert.strictEqual(decidePolicy(policy, { project_context: project(`${policy}\n${competing}`) }, ""), "conflict")
      assert.strictEqual(decidePolicy(policy, { peer: policy }, competing), "conflict")
      assert.strictEqual(decidePolicy(policy, { peer: competing }, policy), "conflict")
    }))

  it.effect("never replaces a non-null owned key, including an empty value", () =>
    Effect.gen(function*() {
      const policy = yield* reference
      assert.strictEqual(policyKey, "latitude_policy")
      assert.strictEqual(decidePolicy(policy, { [policyKey]: null }, ""), "inject")
      assert.strictEqual(decidePolicy(policy, { [policyKey]: "" }, ""), "conflict")
      assert.strictEqual(decidePolicy(policy, { [policyKey]: "occupied" }, policy), "conflict")
      const wrapped = `<latitude_policy>\n${policy}\n</latitude_policy>`
      assert.strictEqual(decidePolicy(policy, { [policyKey]: wrapped }, ""), "duplicate")
    }))

  it.effect("requires every reference threshold and cleanup step in order", () =>
    Effect.gen(function*() {
      const policy = yield* reference
      for (const band of ["0–50%", "50–65%", "65–75%", "75–85%", "85%+"]) {
        assert.strictEqual(decidePolicy(policy, {}, String.replace(policy, `| ${band} |`, "| changed |")), "conflict")
      }
      const steps = Array.filter(String.split(policy, "\n"), (line) => /^[1-7]\. /.test(line))
      assert.lengthOf(steps, 7)
      const reordered = String.replace(policy, Array.join(steps, "\n"), Array.join(Array.reverse(steps), "\n"))
      assert.strictEqual(decidePolicy(policy, {}, reordered), "conflict")
    }))
})
