import { Array as Arr, Effect, Match, Option, String as Str } from "effect"
import type { Selection } from "./config.ts"
import type { Run } from "./projection.ts"
import { baseText } from "./prompt.ts"
import type { Assets } from "./runtime.ts"

type Session = { readonly run: Run; readonly assets: Assets["Service"] }

const explain = Effect.fn("Latitude.explain")(({ base, memory, policy }: Run) => {
  if (base === "pending" || memory === "pending") return Effect.succeed("pending first request")
  const policyReason = Match.value(policy).pipe(
    Match.when("conflict", () => "policy conflict; existing guidance preserved"),
    Match.when("duplicate", () => "reference policy already present"),
    Match.whenOr("inject", "skipped", "pending", () => "Freehand confirmed for this request"),
    Match.exhaustive
  )
  const memoryReason = Match.value(memory).pipe(
    Match.when("unknown", () => "unrecognized Freehand section; meter not confirmed"),
    Match.when("inactive", () => "no active Freehand section (absent or disabled)"),
    Match.when("active", () => policyReason),
    Match.exhaustive
  )
  return Match.value(base).pipe(
    Match.whenOr("forced", "custom", () => `existing ${base} prompt takes precedence`),
    Match.whenOr("latitude", "default", () => memoryReason),
    Match.exhaustive,
    Effect.succeed
  )
})

const reason = Effect.fn("Latitude.reason")((choice: Selection, run: Option.Option<Run>) =>
  Match.valueTags(choice, {
    Off: () => Effect.succeed("disabled by --latitude-off"),
    Invalid: ({ flag }) =>
      Match.value(flag).pipe(
        Match.when("latitude-off", () => "invalid --latitude-off; use a boolean or omit the flag"),
        Match.when("latitude-profile", () => "invalid profile; use latitude or default"),
        Match.exhaustive,
        Effect.succeed
      ),
    Enabled: () => Option.match(run, {
      onNone: () => Effect.succeed("startup failed; reinstall Latitude and reload Pi"),
      onSome: explain
    })
  })
)

const status = Effect.fn("Latitude.status")((choice: Selection, run: Option.Option<Run>, why: string) => {
  const { requested, source, enabled } = Match.value(choice).pipe(
    Match.tag("Off", "Invalid", ({ _tag }) => ({ requested: _tag, source: "flag", enabled: false })),
    Match.tag("Enabled", ({ profile, source }) => ({ requested: profile, source, enabled: Option.isSome(run) })),
    Match.exhaustive
  )
  const { effective, memory, policy } = Option.match(run, {
    onNone: () => ({ effective: "unchanged", memory: "not checked", policy: "skipped" }),
    onSome: ({ base, memory, policy }) => ({
      effective: base === "latitude" && memory !== "active" ? "latitude (meter-free)" : base,
      memory,
      policy
    })
  })
  return Effect.succeed(Arr.join([
    "Latitude — own contributions only",
    `Enabled: ${enabled ? "yes" : "no"}`,
    `Requested: ${requested}`,
    `Effective: ${effective}`,
    `Source: ${source}`,
    `Memory: ${memory}`,
    `Policy: ${policy}`,
    `Reason: ${why}`
  ], "\n"))
})

// Accept no peer text, paths or raw flag values. Reconstruct owned text only.
export const inspect = Effect.fn("Latitude.inspect")(function*(
  args: string,
  choice: Selection,
  session: Option.Option<Session>
): Effect.fn.Return<string> {
  const run = Option.map(session, ({ run }) => run)
  const why = yield* reason(choice, run)
  const active = Option.filter(session, () => choice._tag === "Enabled")
  return yield* Match.value(Str.trim(args)).pipe(
    Match.whenOr("", "status", () => status(choice, run, why)),
    Match.when("prompt", () => {
      if (Option.isSome(active) && active.value.run.base === "latitude") {
        return baseText(active.value.assets.prompt, active.value.run.memory === "active")
      }
      const skipped = Option.exists(run, ({ base }) => base === "default") ? "default profile keeps Pi's base" : why
      return Effect.succeed(`Latitude prompt skipped: ${skipped}.`)
    }),
    Match.when("policy", () =>
      Effect.succeed(
        Option.isSome(active) && active.value.run.policy === "inject"
          ? active.value.assets.policy
          : `Latitude policy skipped: ${why}.`
      )),
    Match.when(Match.string, () => Effect.succeed("Usage: /latitude [status|prompt|policy]")),
    Match.exhaustive
  )
})
