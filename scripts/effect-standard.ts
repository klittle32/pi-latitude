import { Array, Effect, MutableList, Schema, String } from "effect"
import { parseSync, Visitor } from "oxc-parser"

const Problem = Schema.Struct({ line: Schema.Int, message: Schema.String })
type Problem = typeof Problem.Type

// Visit syntax, not source fragments. Oxc owns the synchronous callbacks; each
// check gets a fresh accumulator and the public operation is lazy and repeatable.
export const standardProblems = Effect.fn("Latitude.checkEffectStandard")((relative: string, source: string) =>
  Effect.sync((): ReadonlyArray<Problem> => {
    const app = String.startsWith(relative, "src/")
    const suite = String.startsWith(relative, "test/")
    const script = String.startsWith(relative, "scripts/")
    if (!app && !suite && !script) return []
    const { program, errors } = parseSync(relative, source)
    if (Array.isReadonlyArrayNonEmpty(errors)) return [{ line: 1, message: "Unable to parse file for Effect checks" }]
    const issues = MutableList.make<Problem>()
    const report = (at: number, message: string) => MutableList.append(issues, {
      line: Array.length(String.split(String.slice(source, 0, at), "\n")),
      message
    })
    const functionMessage = "Define operations with Effect.fn, not standalone JavaScript functions"
    const adapter = relative === "src/index.ts"
    const forbiddenRuntime = /^(?:runSync|runPromise|runFork|runCallback|runMain|makeUnsafe)/
    const forbidExecution = app && !adapter
    const parser = relative === "scripts/effect-standard.ts" || relative === "scripts/banned-effect.ts"
    const executionMessage = "Runtime execution belongs only in the Pi adapter; allocate state inside Effect"
    const iteration = ({ start }: { readonly start: number }) => {
      report(start, "Use Effect traversal or Effect collections instead of imperative loops")
    }
    const visitor = new Visitor({
      FunctionDeclaration(node) {
        if (adapter && node.id?.name === "latitude") return
        if (relative === "test/fixtures/probe.ts" && node.id?.name === "probe") return
        report(node.start, functionMessage)
      },
      VariableDeclaration(node) {
        if (node.kind !== "const") report(node.start, "Use immutable bindings and Effect state primitives")
      },
      VariableDeclarator(node) {
        if (parser) return // Oxc requires synchronous callbacks inside the gate Effect.
        const type = node.id.typeAnnotation?.typeAnnotation
        if (
          suite && type?.type === "TSTypeReference" && type.typeName.type === "Identifier" &&
          type.typeName.name === "ExtensionFactory"
        ) return
        if (node.init?.type === "ArrowFunctionExpression" || node.init?.type === "FunctionExpression") {
          report(node.start, functionMessage)
        }
      },
      ExportDefaultDeclaration(node) {
        if (node.declaration.type === "ArrowFunctionExpression" || node.declaration.type === "FunctionExpression") {
          report(node.start, functionMessage)
        }
      },
      ForOfStatement: iteration,
      ForInStatement: iteration,
      ForStatement: iteration,
      DoWhileStatement: iteration,
      WhileStatement: iteration,
      MemberExpression(node) {
        if (!forbidExecution) return
        const key = node.property
        const name = key.type === "Identifier" ? key.name : key.type === "Literal" ? key.value : undefined
        if (typeof name === "string" && forbiddenRuntime.test(name)) {
          report(node.start, executionMessage)
        }
      },
      CallExpression(node) {
        const callee = node.callee
        if (
          app && callee.type === "MemberExpression" && callee.property.type === "Identifier" &&
          /^(?:map|flatMap|filter|reduce|some|every|find|findLast|includes|split|trim|trimEnd|replace|replaceAll|startsWith|endsWith|push|splice|sort)$/
            .test(callee.property.name) &&
          !(callee.object.type === "Identifier" && /^[A-Z]/.test(callee.object.name))
        ) {
          report(node.start, "Use Effect collection and string combinators")
        }
        if (suite && callee.type === "Identifier" && (callee.name === "it" || callee.name === "test")) {
          report(node.start, "Use it.effect from @effect/vitest")
        }
      },
      ImportDeclaration(node) {
        if (
          forbidExecution && String.startsWith(node.source.value, "effect") &&
          Array.some(
            node.specifiers,
            (item) =>
              item.type === "ImportSpecifier" && item.imported.type === "Identifier" &&
              forbiddenRuntime.test(item.imported.name)
          )
        ) {
          report(node.start, executionMessage)
        }
        if (suite && node.source.value === "vitest") {
          report(node.start, "Import test APIs from @effect/vitest")
        }
      }
    })
    visitor.visit(program)
    return MutableList.toArray(issues)
  })
)
