import { Array, Effect, MutableList, String } from "effect"
import { parseSync, Visitor } from "oxc-parser"

interface Problem {
  readonly line: number
  readonly message: string
}

// Visit syntax, not source fragments. Oxc owns the synchronous callbacks; each
// check gets a fresh accumulator and the public operation is lazy and repeatable.
export const standardProblems = Effect.fn("Latitude.checkEffectStandard")((relative: string, source: string) =>
  Effect.sync((): ReadonlyArray<Problem> => {
    const app = String.startsWith(relative, "src/")
    const suite = String.startsWith(relative, "test/")
    if (!app && !suite) return []
    const { program, errors } = parseSync(relative, source)
    if (Array.isReadonlyArrayNonEmpty(errors)) return [{ line: 1, message: "Unable to parse file for Effect checks" }]
    const issues = MutableList.make<Problem>()
    const report = (at: number, message: string) => MutableList.append(issues, {
      line: Array.length(String.split(String.slice(source, 0, at), "\n")),
      message
    })
    const functionMessage = "Define operations with Effect.fn, not standalone JavaScript functions"
    const adapter = relative === "src/index.ts"
    const iteration = ({ start }: { readonly start: number }) => {
      if (app) report(start, "Use Effect traversal or Effect collections instead of imperative loops")
    }
    const visitor = new Visitor({
      FunctionDeclaration(node) {
        if (app && !(adapter && node.id?.name === "latitude")) report(node.start, functionMessage)
      },
      VariableDeclaration(node) {
        if (app && node.kind !== "const") report(node.start, "Use immutable bindings and Effect state primitives")
      },
      VariableDeclarator(node) {
        if (app && (node.init?.type === "ArrowFunctionExpression" || node.init?.type === "FunctionExpression")) {
          report(node.start, functionMessage)
        }
      },
      ForOfStatement: iteration,
      ForInStatement: iteration,
      ForStatement: iteration,
      DoWhileStatement: iteration,
      WhileStatement: iteration,
      MemberExpression(node) {
        if (!app || adapter) return
        const key = node.property
        const name = key.type === "Identifier" ? key.name : key.type === "Literal" ? key.value : undefined
        if (typeof name === "string" && /^(?:runSync|runPromise|runFork|runCallback|runMain|makeUnsafe)/.test(name)) {
          report(node.start, "Runtime execution belongs only in the Pi adapter; allocate state inside Effect")
        }
      },
      CallExpression(node) {
        const callee = node.callee
        if (suite && callee.type === "Identifier" && (callee.name === "it" || callee.name === "test")) {
          report(node.start, "Use it.effect from @effect/vitest")
        }
      },
      ImportDeclaration(node) {
        if (
          suite && node.source.value === "vitest" &&
          Array.some(
            node.specifiers,
            (item) =>
              item.type !== "ImportSpecifier" || item.imported.type !== "Identifier" || item.imported.name !== "vi"
          )
        ) {
          report(node.start, "Import test APIs from @effect/vitest; only vi is a Vitest host adapter")
        }
      }
    })
    visitor.visit(program)
    return MutableList.toArray(issues)
  })
)
