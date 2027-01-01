import { assert, describe, it } from "@effect/vitest"
import { Array as Arr, Effect, pipe } from "effect"
import { bannedEffectProblems as problemsFor } from "../scripts/banned-effect.ts"

const messagesFor = Effect.fn("messagesFor")(function*(source: string) {
  return pipe(yield* problemsFor(source), Arr.map((problem) => problem.message), Arr.join("\n"))
})

describe("banned Effect slips", () => {
  it.effect("reports aliased, bracket, and globalThis spellings", () =>
    Effect.gen(function*() {
      const messages = yield* messagesFor(`
      const { parse, stringify } = JSON
      const { log } = console
      const { random } = Math
      const { now } = Date
      const { env } = process
      const { setTimeout: later } = globalThis
      export const roundTrip = (text: string) => parse(stringify(parse(text)))
      export const reparse = (text: string) => JSON["parse"](text)
      export const announce = (message: string) => log(message)
      export const roll = () => Math["random"]() + random()
      export const stamp = () => Date["now"]() + now()
      export const home = () => env["HOME"] ?? process["env"]["HOME"]
      export const wait = (task: () => void) => later(task, 0) + globalThis["setTimeout"](task, 0)
      export const id = () => crypto["randomUUID"]()
      export const page = (url: string) => globalThis["fetch"](url)
      export const pending = () => new globalThis["Promise"]((resolve: (value: number) => void) => resolve(1))
      export const made = () => new Date()
      export class LettaFailed extends TypeError {}
      export const Boom = class extends Error {}
    `)
      Arr.forEach([
        "JSON.parse",
        "JSON.stringify",
        "console",
        "Math.random",
        "Date.now",
        "process.env",
        "setTimeout",
        "crypto.randomUUID",
        "fetch",
        "Promise",
        "Date",
        "TypeError",
        "Error"
      ], (needle) => assert.include(messages, needle))
    }))

  it.effect("reports dynamic Node loads and a generator passed to Effect.gen", () =>
    Effect.gen(function*() {
      const messages = yield* messagesFor(`
      import { createRequire } from "node:module"
      import { env } from "node:process"
      const req = createRequire(import.meta.url)
      const fs = await import("node:fs")
      export { readFileSync } from "node:fs"
      export { createServer } from "node:http"
      export const file = () => fs.readFileSync("a", "utf8")
      export const required = () => req("node:child_process")
      export const builtin = () => process.getBuiltinModule("node:fs")
      export const path = () => env.PATH
      function* readSettings() {
        try {
          return 1
        } catch {
          return 0
        }
      }
      export const settings = Effect.gen(readSettings)
    `)
      assert.include(messages, "node:fs")
      assert.include(messages, "node:http")
      assert.include(messages, "node:child_process")
      assert.include(messages, "process.env")
      assert.include(messages, "try/catch inside an Effect generator")
    }))

  it.effect.each([
    "export const value = Promise.resolve(1)",
    "const P = globalThis.Promise; export const wait = P[\"all\"]([])",
    "const { race: first } = Promise; export const wait = first([])"
  ])("rejects direct and aliased Promise calls %#", (sample) =>
    Effect.gen(function*() {
      assert.isNotEmpty(yield* problemsFor(sample), sample)
    }))

  it.effect("permits a host bridge", () =>
    Effect.gen(function*() {
      assert.deepStrictEqual(yield* problemsFor("export const run = Effect.promise(() => host.run())"), [])
    }))

  it.effect("rejects top-level await and ordinary exception control flow", () =>
    Effect.gen(function*() {
      assert.isNotEmpty(yield* problemsFor("export const value = await host.run()"))
      assert.isNotEmpty(yield* problemsFor("export const nested = [await host.run()]"))
      assert.deepStrictEqual(
        yield* problemsFor("export const content = \"await\"; export const run = Fiber.await(fiber)"),
        []
      )
      assert.isNotEmpty(yield* problemsFor("export function run() { try { work() } catch { recover() } }"))
    }))

  it.effect("rejects direct environment capture and Node HTTP imports", () =>
    Effect.gen(function*() {
      assert.isNotEmpty(yield* problemsFor("export const host = { env: process.env }"))
      assert.isNotEmpty(yield* problemsFor("import { createServer } from \"node:http\""))
    }))

  it.effect("rechecks independently and deduplicates only identical diagnostics on the same line", () =>
    Effect.gen(function*() {
      const check = problemsFor("Date.now(); Date.now(); Math.random()\nDate.now()")
      const expected = [
        { line: 1, message: "Date.now is banned. Use Clock or DateTime." },
        { line: 1, message: "Math.random is banned. Use Random." },
        { line: 2, message: "Date.now is banned. Use Clock or DateTime." }
      ]
      assert.deepStrictEqual(yield* check, expected)
      assert.deepStrictEqual(yield* check, expected)
    }))
})
