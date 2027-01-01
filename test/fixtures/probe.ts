import { getCurrentSystemMessage } from "@earendil-works/pi-ai"
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent"
import { Array as Arr, Option, String as Str } from "effect"

// Synthetic contributions only. The early marker exposes handler order to the recorder.
export default function probe(pi: ExtensionAPI) {
  pi.on("before_agent_start", ({ systemPromptOptions: options }) => {
    if (options.customPrompt !== undefined || options.forceSystemPrompt !== undefined) return
    options.customPrompt = "probe base"
    options.sections.probe_order = options.sections.freehand === undefined ? "unseen" : "seen"
  })

  pi.on("context_with_system", ({ messages }) => {
    const current = getCurrentSystemMessage(messages)?.sections
    if (
      current?.probe_order === undefined || current.preamble !== "probe base" || current.probe_policy !== undefined ||
      !Str.includes(current.freehand ?? "", "`[freehand]` resource meter")
    ) return undefined

    // Patch just the latest preamble declaration in the request copy, not Pi's history.
    const owner = Arr.findLast(messages, (m) => m.role === "system" && m.sections?.preamble !== undefined)
    if (Option.isNone(owner)) return undefined
    return {
      messages: Arr.map(messages, (m) =>
        m === owner.value && m.role === "system" ?
          {
            ...m,
            sections: {
              ...m.sections,
              preamble: "probe with meter",
              probe_policy: "<probe_policy>\npolicy\n</probe_policy>"
            }
          } :
          m)
    }
  })
}
