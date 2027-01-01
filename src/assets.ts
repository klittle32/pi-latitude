import { Array, Context, Effect, FileSystem, Layer, Path, Schema, String } from "effect"
import { baseText, hasSingleMeter } from "./prompt.ts"

const AssetName = Schema.Literals(["latitude.md", "context-management.md"])

// Validate the policy's outline, not its prose. Only the check sees normalized lines.
const prose = Schema.String.check(Schema.isPattern(/^[^#|\s]/))
const policyOutline = Schema.Tuple([
  Schema.Literal("# Freehand context management"),
  prose,
  Schema.Literal("| Context used | Action |"),
  Schema.Literal("| --- | --- |"),
  ...Array.map(
    ["0–50%", "50–65%", "65–75%", "75–85%", "85%+"],
    (band) =>
      Schema.String.check(Schema.isStartingWith(`| ${band} | `), Schema.isPattern(/^\| [^|]+ \| [^|\s][^|]* \|$/))
  ),
  Schema.Literal("## Cleanup order"),
  ...Array.makeBy(7, (i) => Schema.String.check(Schema.isStartingWith(`${i + 1}. `), Schema.isPattern(/^\d+\. \S/))),
  prose
])

export class StartupError
  extends Schema.TaggedError<StartupError, { readonly brand: unique symbol }>()("StartupError", { asset: AssetName })
{
  override get message() {
    return `Latitude disabled: cannot load ${this.asset}. Reinstall Latitude and reload Pi.`
  }
}

const readAsset = Effect.fn("Latitude.readAsset")(function*(asset: typeof AssetName.Type) {
  const path = yield* Path.Path
  const fs = yield* FileSystem.FileSystem
  const file = yield* path.fromFileUrl(new URL(`../docs/reference/${asset}`, import.meta.url))
  const text = yield* fs.readFileString(file)
  if (asset === "context-management.md") {
    const lines = Array.map(String.split(String.trimEnd(text), /\r?\n(?:[ \t]*\r?\n)*/), String.trimEnd)
    yield* Schema.decodeUnknownEffect(policyOutline)(lines)
  } else {
    if (!(yield* hasSingleMeter(text))) return yield* new StartupError({ asset })
    yield* Schema.decodeEffect(Schema.String.check(Schema.isPattern(/\S/)))(yield* baseText(text, false))
  }
  return text
}, (effect, asset) => Effect.mapError(effect, () => new StartupError({ asset })))

export class Assets extends Context.Service<Assets, {
  readonly prompt: string
  readonly policy: string
}>()("pi-latitude/runtime/Assets") {
  static readonly layer = Layer.effect(
    Assets,
    Effect.gen(function*() {
      const prompt = yield* readAsset("latitude.md")
      const policy = yield* readAsset("context-management.md")
      return Assets.of({ prompt, policy })
    })
  )
}
