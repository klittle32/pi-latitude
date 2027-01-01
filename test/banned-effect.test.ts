import { assert, describe, it } from "@effect/vitest"
import { Array as Arr, pipe } from "effect"
import { bannedEffectProblems as problemsFor } from "../scripts/banned-effect.ts"

describe("banned Effect slips", () => {
  it("reports aliased, bracket, and globalThis spellings", () => {
    const source = `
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
    `
    const messages = pipe(problemsFor(source), Arr.map((problem) => problem.message), Arr.join("\n"))
    for (
      const needle of [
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
      ]
    ) {
      assert.include(messages, needle)
    }
  })

  it("reports dynamic Node loads and a generator passed to Effect.gen", () => {
    const source = `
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
    `
    const messages = pipe(problemsFor(source), Arr.map((problem) => problem.message), Arr.join("\n"))
    assert.include(messages, "node:fs")
    assert.include(messages, "node:http")
    assert.include(messages, "node:child_process")
    assert.include(messages, "process.env")
    assert.include(messages, "try/catch")
  })

  it("rejects direct and aliased Promise calls but permits a host bridge", () => {
    for (const sample of [
      "export const value = Promise.resolve(1)",
      "const P = globalThis.Promise; export const wait = P[\"all\"]([])",
      "const { race: first } = Promise; export const wait = first([])"
    ]) {
      assert.isNotEmpty(problemsFor(sample), sample)
    }
    assert.deepStrictEqual(problemsFor("export const run = Effect.promise(() => host.run())"), [])
  })

  it("rejects top-level await and ordinary exception control flow", () => {
    assert.isNotEmpty(problemsFor("export const value = await host.run()"))
    assert.isNotEmpty(problemsFor("export const nested = [await host.run()]"))
    assert.deepStrictEqual(problemsFor("export const content = \"await\"; export const run = Fiber.await(fiber)"), [])
    assert.isNotEmpty(problemsFor("export function run() { try { work() } catch { recover() } }"))
  })

  it("rejects direct environment capture and Node HTTP imports", () => {
    assert.isNotEmpty(problemsFor("export const host = { env: process.env }"))
    assert.isNotEmpty(problemsFor("import { createServer } from \"node:http\""))
  })
})
