import { assert, describe, it } from "@effect/vitest"
import { Array, Effect, String } from "effect"
import { bannedEffectProblems } from "../scripts/banned-effect.ts"

const messages = Effect.fn("Test.bannedMessages")(function*(source: string, relative = "fixture.ts") {
  const problems = yield* bannedEffectProblems(source, relative)
  return Array.join(Array.map(problems, (problem) => problem.message), "\n")
})

describe("Oxc Effect gate", () => {
  it.effect.each<readonly [string, string]>([
    ["const { JSON: { ['parse']: read } } = globalThis; read?.('{}')", "JSON.parse"],
    ["const key = `now`; const clock = Date[key]; (0, clock)()", "Date.now"],
    ["const invoke = (globalThis?.['fetch'] satisfies typeof fetch)!; invoke('url')", "fetch"],
    ["const { Promise: P } = globalThis; new P<number>(() => {})", "new Promise"],
    ["const { process: { env: config } } = globalThis", "process.env"],
    ["const Problem = globalThis['RangeError']; class Failure extends Problem {}", "extends RangeError"],
    ["const random = Math.random; function test(Math) { return random() }", "Math.random"],
    ["const id = 'node:fs/promises'; import(id)", "node:fs"],
    ["export * as files from 'node:path'", "node:path"],
    [
      "import * as m from 'module'; const load = m.createRequire(import.meta.url); load(`node:timers/promises`)",
      "node:timers"
    ],
    ["const load = require; load('child_process')", "node:child_process"],
    ["const { createRequire: make } = await import('node:module'); make(import.meta.url)('fs')", "node:fs"],
    ["const { getBuiltinModule: load } = process; load('https')", "node:https"],
    ["const x = [() => { try { start() } finally { end() } }]", "try/catch"],
    ["const x = `${await host.read()}`", "await is banned"],
    ["for await (const item of stream) { consume(item) }", "await is banned"],
    ["class Host { async *read() {} }", "async function"],
    ["const handler = { run: async value => value }", "async function"],
    [
      "import { Effect as E } from 'effect'; E.fn('f')(f); function* f() { try {} catch {} }",
      "inside an Effect generator"
    ]
  ])("resolves executable syntax %#", ([source, expected]) =>
    Effect.gen(function*() {
      assert.include(yield* messages(source), expected)
    }))

  it.effect.each([
    "const expression = /try|catch|await|Date.now\\(\\)/; /* Promise.reject() */",
    "const fake = { async() {}, await: 'await', try: 'catch' }; fake.async()",
    "import { fetch, Error, Promise } from 'host'; fetch(); class X extends Error {}; Promise.all([])",
    "function test({ JSON, Math }, [Date]) { return [JSON.parse(), Math.random(), new Date()] }",
    "{ function later() { return process.env } const process = host }",
    "function local() { return require('fs'); function require() {} }",
    "const read = (globalThis) => globalThis['crypto'].randomUUID()",
    "const x = y; const y = x; x()",
    "function use() { return host.createRequire('module')('node:fs') }"
  ])("does not treat local names, properties or prose as globals %#", (source) =>
    Effect.gen(function*() {
      assert.deepStrictEqual(yield* bannedEffectProblems(source), [])
    }))

  it.effect("keeps lexical shadowing inside its block and reports the outer call line", () =>
    Effect.gen(function*() {
      const source = "{ const Date = fake; Date.now() }\r\nDate.now()"
      assert.deepStrictEqual(yield* bannedEffectProblems(source), [
        { line: 2, message: "Date.now is banned. Use Clock or DateTime." }
      ])
    }))

  it.effect("visits expressions inside TSX without treating JSX text as syntax", () =>
    Effect.gen(function*() {
      const source = "const ui = <p>await Promise.resolve() {Math.random()}</p>"
      assert.strictEqual(yield* messages(source, "view.tsx"), "Math.random is banned. Use Random.")
      assert.deepStrictEqual(yield* bannedEffectProblems(source), yield* bannedEffectProblems(source, "view.tsx"))
      assert.isTrue(String.includes(yield* messages("const ="), "Unable to parse"))
    }))
})
