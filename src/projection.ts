import { contentText, getCurrentSystemMessage } from "@earendil-works/pi-ai"
import type { ContextWithSystemEvent } from "@earendil-works/pi-coding-agent"
import { Array as Arr, Hash, Option, String as Str } from "effect"
import { decidePolicy, type PolicyDecision, policyKey } from "./policy.ts"
import { type Base, baseText } from "./prompt.ts"
import type { Assets } from "./runtime.ts"

// Compatibility fingerprint, not authentication. Freehand 1c20dc9 renders a
// static section except for the session-specific path. Check the *entire* body
// after replacing that one value; an unsupported revision fails closed.
export const capability = (section: string | null | undefined, sessionId: string) => {
  if (section === undefined || section === null) return "inactive"
  const mirror = Str.match(section, /\nYour live conversation transcript is mirrored at: ([^\r\n]+)\n/)
  if (Option.isNone(mirror)) return "unknown"
  const path = mirror.value[1]
  if (path === undefined || sessionId === "") return "unknown"
  const portable = Str.replaceAll(path, "\\", "/")
  if (
    !Str.endsWith(portable, `/${sessionId}/transcript.json`) &&
    !Str.endsWith(portable, `/pi-freehand-memory-${sessionId}/transcript.json`)
  ) return "unknown"
  const normalized = Str.replace(section, path, "<path>")
  return normalized.length === 1650 && Hash.string(normalized) === -757866265 ? "active" : "unknown"
}

export interface Run {
  readonly base: Base | "pending"
  readonly memory: ReturnType<typeof capability> | "pending"
  readonly policy: PolicyDecision | "skipped" | "pending"
}

export const pending: Run = { base: "pending", memory: "pending", policy: "pending" }
type Messages = ContextWithSystemEvent["messages"]

export const project = (messages: Messages, sessionId: string, base: Run["base"], assets: Assets["Service"]): {
  readonly status: Run
  readonly result?: { messages: Messages }
} => {
  const current = getCurrentSystemMessage(messages)
  const sections = current?.sections
  const memory = capability(sections?.freehand, sessionId)
  const skipped: Run = { base, memory, policy: "skipped" }
  if (current === undefined || sections === undefined || (base !== "latitude" && base !== "default")) {
    return { status: skipped }
  }
  if (base === "latitude" ? sections.preamble !== baseText(assets.prompt, false) : sections.rules === undefined) {
    return { status: { ...skipped, base: "custom" } }
  }
  if (memory !== "active") return { status: skipped }

  const policy = decidePolicy(assets.policy, sections, contentText(current.content))
  // Rewrite only the current declaration, on a copy. Earlier sections, messages,
  // metadata and executable tool deltas stay in place. A later null also counts
  // as a declaration: it must not erase our newly projected policy.
  const preamble = Arr.findLast(messages, (m) => m.role === "system" && m.sections?.preamble !== undefined)
  const slot = Arr.findLast(messages, (m) => m.role === "system" && m.sections?.[policyKey] !== undefined)
  if (Option.isNone(preamble)) return { status: skipped }
  const target = Option.getOrElse(slot, () => preamble.value)
  const projected = Arr.map(messages, (message) => {
    if (message.role !== "system") return message
    const replace = base === "latitude" && message === preamble.value
    const inject = message === target && policy === "inject"
    if (!replace && !inject) return message
    return {
      ...message,
      sections: {
        ...message.sections,
        ...(replace ? { preamble: baseText(assets.prompt, true) } : {}),
        ...(inject ? { [policyKey]: `<${policyKey}>\n${assets.policy}\n</${policyKey}>` } : {})
      }
    }
  })
  return { status: { base, memory, policy }, result: { messages: projected } }
}
