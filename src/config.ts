import { Config, ConfigProvider, Effect, Option, Schema } from "effect"

export const Profile = Schema.Literals(["latitude", "default"])
export type Profile = typeof Profile.Type

export type Selection =
  | { readonly _tag: "Off" }
  | { readonly _tag: "Invalid" }
  | { readonly _tag: "Enabled"; readonly profile: Profile; readonly source: "implicit" | "flag" }

const offFlag = Config.schema(Schema.Boolean, "latitude-off").pipe(Config.withDefault(false))
const profileFlag = Config.schema(Profile, "latitude-profile").pipe(Config.option)

// Check Pi's transport types before Config can stringify values or treat null as omitted.
const isOffValue = Schema.is(Schema.UndefinedOr(Schema.Boolean))
const isProfileValue = Schema.is(Schema.UndefinedOr(Schema.String))

export const select = Effect.fn("Latitude.select")(function*(
  off: unknown,
  profile: unknown
): Effect.fn.Return<Selection, Config.ConfigError> {
  const flags = ConfigProvider.fromUnknown(
    { "latitude-off": off, "latitude-profile": profile },
    { preserveEmptyStrings: true }
  )
  if (!isOffValue(off)) return { _tag: "Invalid" }
  if (yield* offFlag.parse(flags)) return { _tag: "Off" }
  if (!isProfileValue(profile)) return { _tag: "Invalid" }
  const selected = yield* profileFlag.parse(flags)
  return Option.isSome(selected)
    ? { _tag: "Enabled", profile: selected.value, source: "flag" }
    : { _tag: "Enabled", profile: "latitude", source: "implicit" }
}, Effect.orElseSucceed((): Selection => ({ _tag: "Invalid" })))
