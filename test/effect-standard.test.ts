import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { standardProblems } from "../scripts/effect-standard.ts"

describe("100% Effect contract", () => {
  it.effect("rejects standalone helpers, imperative traversal and runtime escapes", () =>
    Effect.forEach([
      "export const decide = (s: string) => s",
      "const impl = function () { return 1 }",
      "export function decide() { return 2 }",
      "for (const key of keys) consume(key)",
      "let count = 1",
      "const n = Effect.runSync(action)",
      "const run = E['runPromise']",
      "const state = Ref.makeUnsafe(1)",
      "export default (x: string) => x",
      "const text = source.trim()",
      "const found = values.filter(keep)",
      "import { runSync as invoke } from 'effect/Effect'"
    ], (source) => Effect.gen(function*() {
      const violations = yield* standardProblems("src/domain.ts", `// fixture\n${source}`)
      assert.lengthOf(violations, 1, source)
      assert.strictEqual(violations[0]?.line, 2)
    }), { discard: true }))

  it.effect("distinguishes Effect combinators, required Pi callbacks and tests", () =>
    Effect.gen(function*() {
      const fixture = `export const choose = Effect.fn("choose")((v: string) => Effect.succeed(v))
        // const fake = () => Effect.runSync(1)
        const text = "it('not a case')"`
      assert.isEmpty(yield* standardProblems("src/choice.ts", fixture))
      assert.isEmpty(
        yield* standardProblems("src/index.ts", "export default function latitude(pi) { Effect.runSync(bind(pi)) }")
      )
      assert.isNotEmpty(yield* standardProblems("src/index.ts", "function extra() {}"))
      const file = "test/example.test.ts"
      assert.isNotEmpty(yield* standardProblems(file, `const helper = (v: string) => v`))
      assert.isNotEmpty(yield* standardProblems(file, `it("plain", () => {})`))
      assert.isNotEmpty(yield* standardProblems(file, `import { test as example } from "vitest"`))
      assert.isEmpty(yield* standardProblems(file, `it.effect("example", () => Effect.void)`))
    }))
})
