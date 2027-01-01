import { Array as Arr, Match, String as Str } from "effect"
import type { Selection } from "./config.ts"
import type { Run } from "./projection.ts"
import { baseText } from "./prompt.ts"
import type { Assets } from "./runtime.ts"

const explain = (run: Run) => {
  if (run.base === "pending" || run.memory === "pending") return "pending first request"
  if (run.base === "forced" || run.base === "custom") return `existing ${run.base} prompt takes precedence`
  if (run.memory === "unknown") return "unrecognized Freehand section; meter not confirmed"
  if (run.memory === "inactive") return "no active Freehand section (absent or disabled)"
  if (run.policy === "conflict") return "policy conflict; existing guidance preserved"
  if (run.policy === "duplicate") return "reference policy already present"
  return "Freehand confirmed for this request"
}

// Accept no peer text, paths or raw flag values. Reconstruct owned text only.
export const inspect = (args: string, choice: Selection, session?: {
  readonly run: Run
  readonly assets: Assets["Service"]
}) => {
  const command = Str.trim(args)
  const reason = Match.value(choice).pipe(
    Match.tag("Off", () => "disabled by --latitude-off"),
    Match.tag("Invalid", ({ flag }) =>
      flag === "latitude-off"
        ? "invalid --latitude-off; use a boolean or omit the flag"
        : "invalid profile; use latitude or default"),
    Match.tag(
      "Enabled",
      () => session === undefined ? "startup failed; reinstall Latitude and reload Pi" : explain(session.run)
    ),
    Match.exhaustive
  )
  const run = session?.run
  const enabled = choice._tag === "Enabled" && session !== undefined
  if (command === "prompt") {
    if (enabled && session.run.base === "latitude") {
      return baseText(session.assets.prompt, session.run.memory === "active")
    }
    return `Latitude prompt skipped: ${run?.base === "default" ? "default profile keeps Pi's base" : reason}.`
  }
  if (command === "policy") {
    return enabled && session.run.policy === "inject" ? session.assets.policy : `Latitude policy skipped: ${reason}.`
  }
  if (command !== "" && command !== "status") return "Usage: /latitude [status|prompt|policy]"
  const effective = run?.base === "latitude" && run.memory !== "active" ? "latitude (meter-free)" : run?.base
  return Arr.join([
    "Latitude — own contributions only",
    `Enabled: ${enabled ? "yes" : "no"}`,
    `Requested: ${choice._tag === "Enabled" ? choice.profile : choice._tag}`,
    `Effective: ${effective ?? "unchanged"}`,
    `Source: ${choice._tag === "Enabled" ? choice.source : "flag"}`,
    `Memory: ${run?.memory ?? "not checked"}`,
    `Policy: ${run?.policy ?? "skipped"}`,
    `Reason: ${reason}`
  ], "\n")
}
