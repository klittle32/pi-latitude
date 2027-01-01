import { contentText, getCurrentSystemMessage } from "@earendil-works/pi-ai"
import type { ContextWithSystemEvent } from "@earendil-works/pi-coding-agent"
import { Array, Effect, Hash, Option, Schema, String } from "effect"
import { Assets } from "./assets.ts"
import { decidePolicy, PolicyDecision, policyKey } from "./policy.ts"
import { Base, baseText } from "./prompt.ts"

const Capability = Schema.Literals(["inactive", "unknown", "active"])
export const Run = Schema.Struct({
  base: Schema.Union([Base, Schema.Literal("pending")]),
  memory: Schema.Union([Capability, Schema.Literal("pending")]),
  policy: Schema.Union([PolicyDecision, Schema.Literals(["skipped", "pending"])])
})
export type Run = typeof Run.Type
export const pending: Run = { base: "pending", memory: "pending", policy: "pending" }

type Messages = ContextWithSystemEvent["messages"]
type Plan = {
  readonly status: Run
  readonly result: Option.Option<{ messages: Messages }>
}

// Compatibility fingerprint, not authentication. Freehand 1c20dc9 renders a
// static section except for the session-specific path. Check the *entire* body
// after replacing that one value; an unsupported revision fails closed.
export const capability = Effect.fn("Latitude.capability")((section: string | null | undefined, sessionId: string) =>
  Effect.sync((): typeof Capability.Type => {
    const signal = Option.fromNullishOr(section)
    if (Option.isNone(signal)) return "inactive"
    const path = String.match(signal.value, /\nYour live conversation transcript is mirrored at: ([^\r\n]+)\n/).pipe(
      Option.flatMap(Array.get(1))
    )
    if (Option.isNone(path) || sessionId === "") return "unknown"
    const portable = String.replaceAll(path.value, "\\", "/")
    if (
      !String.endsWith(portable, `/${sessionId}/transcript.json`) &&
      !String.endsWith(portable, `/pi-freehand-memory-${sessionId}/transcript.json`)
    ) return "unknown"
    const normalized = String.replace(signal.value, path.value, "<path>")
    return String.length(normalized) === 1650 && Hash.string(normalized) === -757866265 ? "active" : "unknown"
  })
)

// A later null is a declaration too: injecting earlier would let it erase the policy.
const lastDeclaration = Effect.fn("Latitude.lastDeclaration")((messages: Messages, key: string) =>
  Effect.sync(() => Array.findLast(messages, (m) => m.role === "system" && m.sections?.[key] !== undefined))
)

export const project = Effect.fn("Latitude.project")(function*(
  messages: Messages,
  sessionId: string,
  base: Run["base"]
): Effect.fn.Return<Plan, never, Assets> {
  const current = getCurrentSystemMessage(messages)
  const memory = yield* capability(current?.sections?.freehand, sessionId)
  const skipped: Plan = { status: { base, memory, policy: "skipped" }, result: Option.none() }
  if (current?.sections === undefined || (base !== "latitude" && base !== "default")) return skipped

  const { sections } = current
  const assets = yield* Assets
  const owned = base === "latitude"
    ? sections.preamble === (yield* baseText(assets.prompt, false))
    : sections.rules !== undefined
  if (!owned) return { ...skipped, status: { ...skipped.status, base: "custom" } }
  if (memory !== "active") return skipped

  const preamble = yield* lastDeclaration(messages, "preamble")
  if (Option.isNone(preamble)) return skipped
  const slot = yield* lastDeclaration(messages, policyKey)
  const target = Option.getOrElse(slot, () => preamble.value)
  const policy = yield* decidePolicy(assets.policy, sections, contentText(current.content))
  const upgrade = base === "latitude" ? Option.some(yield* baseText(assets.prompt, true)) : Option.none()

  // Rewrite only the current declarations, on a copy. Earlier sections, messages,
  // metadata and executable tool deltas stay in place.
  const projected = Array.map(messages, (message) => {
    if (message.role !== "system") return message
    const replace = message === preamble.value && Option.isSome(upgrade)
    const inject = message === target && policy === "inject"
    if (!replace && !inject) return message
    return {
      ...message,
      sections: {
        ...message.sections,
        ...(replace ? { preamble: upgrade.value } : {}),
        ...(inject ? { [policyKey]: `<${policyKey}>\n${assets.policy}\n</${policyKey}>` } : {})
      }
    }
  })
  return { status: { base, memory, policy }, result: Option.some({ messages: projected }) }
})
