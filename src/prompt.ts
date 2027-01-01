import { Effect, Match, Option, Predicate, Schema, String } from "effect"
import { Profile } from "./config.ts"

export const Base = Schema.Union([Profile, Schema.Literals(["forced", "custom"])])
export type Base = typeof Base.Type

// Empty values are still explicit choices even when Pi renders its stock prose.
export const selectBase = Effect.fn("Latitude.selectBase")(function*(options: {
  readonly forceSystemPrompt?: string | undefined
  readonly customPrompt?: string | undefined
}, profile: Profile = "latitude"): Effect.fn.Return<Base> {
  return Match.value(options).pipe(
    Match.when({ forceSystemPrompt: Predicate.isNotUndefined }, (): Base => "forced"),
    Match.when({ customPrompt: Predicate.isNotUndefined }, (): Base => "custom"),
    Match.orElse(() => profile)
  )
})

const meterParagraph = /^The resource meter reports [^\r\n]+\.\r?\n\r?\n/m

export const baseText = Effect.fn("Latitude.baseText")(function*(reference: string, meter: boolean) {
  return meter ? reference : String.replace(reference, meterParagraph, "")
})

// Reject damaged assets rather than publishing a meter-free variant with a second claim.
export const hasSingleMeter = Effect.fn("Latitude.hasSingleMeter")(function*(text: string) {
  if (Option.isNone(String.match(text, meterParagraph))) return false
  return !String.includes(yield* baseText(text, false), "The resource meter reports")
})
