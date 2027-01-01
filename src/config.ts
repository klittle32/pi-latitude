import { Config, ConfigProvider, Effect, Option, Schema } from "effect"

export const Profile = Schema.Literals(["latitude", "default"])
export type Profile = typeof Profile.Type

export const Flag = Schema.Literals(["latitude-off", "latitude-profile"])
export type Flag = typeof Flag.Type

export type Selection =
  | { readonly _tag: "Off" }
  | { readonly _tag: "Invalid"; readonly flag: Flag }
  | { readonly _tag: "Enabled"; readonly profile: Profile; readonly source: "implicit" | "flag" }

const offFlag = Config.schema(Schema.Boolean, "latitude-off").pipe(Config.withDefault(false))
const profileFlag = Config.schema(Profile, "latitude-profile").pipe(Config.option)

// Check Pi's transport types before Config can stringify values or treat null as omitted.
const isOffValue = Schema.is(Schema.UndefinedOr(Schema.Boolean))
const isProfileValue = Schema.is(Schema.UndefinedOr(Schema.String))

export const select = Effect.fn("Latitude.select")(
  function*(
    off: unknown,
    profile: unknown
  ): Effect.fn.Return<Selection, Flag> {
    if (!isOffValue(off)) return yield* Effect.fail<Flag>("latitude-off")
    const flags = ConfigProvider.fromUnknown(
      { "latitude-off": off, "latitude-profile": profile },
      { preserveEmptyStrings: true }
    )
    if (yield* Effect.mapError(offFlag.parse(flags), (): Flag => "latitude-off")) return { _tag: "Off" }
    if (!isProfileValue(profile)) return yield* Effect.fail<Flag>("latitude-profile")
    const selected = yield* Effect.mapError(profileFlag.parse(flags), (): Flag => "latitude-profile")
    return Option.isSome(selected)
      ? { _tag: "Enabled", profile: selected.value, source: "flag" }
      : { _tag: "Enabled", profile: "latitude", source: "implicit" }
  },
  Effect.match({
    onFailure: (flag): Selection => ({ _tag: "Invalid", flag }),
    onSuccess: (selection) => selection
  })
)
