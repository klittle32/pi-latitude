import { String as Str } from "effect"
import type { Profile } from "./config.ts"

export type Base = "forced" | "custom" | Profile

// Empty values are still explicit choices even when Pi renders its stock prose.
export const selectBase = (options: {
  readonly forceSystemPrompt?: string | undefined
  readonly customPrompt?: string | undefined
}, profile: Profile = "latitude"): Base => {
  if (options.forceSystemPrompt !== undefined) return "forced"
  if (options.customPrompt !== undefined) return "custom"
  return profile
}

const meterParagraph = /^The resource meter reports [^\r\n]+\.\r?\n\r?\n/m

export const baseText = (reference: string, meter: boolean): string =>
  meter ? reference : Str.replace(reference, meterParagraph, "")

// Reject damaged assets rather than publishing a meter-free variant with a second claim.
export const hasSingleMeter = (text: string): boolean =>
  meterParagraph.test(text) && !Str.includes(baseText(text, false), "The resource meter reports")
