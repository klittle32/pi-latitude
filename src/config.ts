import { Config, ConfigProvider, Effect, Option, Schema } from "effect"

export const Profile = Schema.Literals(["latitude", "default"])
export type Profile = typeof Profile.Type

export const Flag = Schema.Literals(["latitude-off", "latitude-profile"])
export type Flag = typeof Flag.Type

export const Selection = Schema.TaggedUnion({
  Off: {},
  Invalid: { flag: Flag },
  Enabled: { profile: Profile, source: Schema.Literals(["implicit", "flag"]) }
})
export type Selection = typeof Selection.Type
const { Off, Invalid, Enabled } = Selection.cases

const offFlag = Config.schema(Schema.Boolean, "latitude-off").pipe(Config.withDefault(false))
const profileFlag = Config.schema(Profile, "latitude-profile").pipe(Config.option)

// Check Pi's transport types before Config can stringify values or treat null as omitted.
const decodeOff = Schema.decodeUnknownEffect(Schema.UndefinedOr(Schema.Boolean))
const decodeProfile = Schema.decodeUnknownEffect(Schema.UndefinedOr(Schema.String))

export const select = Effect.fn("Latitude.select")(
  function*(
    off: unknown,
    profile: unknown
  ): Effect.fn.Return<Selection, Flag> {
    yield* Effect.mapError(decodeOff(off), (): Flag => "latitude-off")
    const flags = ConfigProvider.fromUnknown(
      { "latitude-off": off, "latitude-profile": profile },
      { preserveEmptyStrings: true }
    )
    if (yield* Effect.mapError(offFlag.parse(flags), (): Flag => "latitude-off")) return Off.make({})
    yield* Effect.mapError(decodeProfile(profile), (): Flag => "latitude-profile")
    const selected = yield* Effect.mapError(profileFlag.parse(flags), (): Flag => "latitude-profile")
    return Option.match(selected, {
      onSome: (profile) => Enabled.make({ profile, source: "flag" }),
      onNone: () => Enabled.make({ profile: "latitude", source: "implicit" })
    })
  },
  Effect.match({
    onFailure: (flag) => Invalid.make({ flag }),
    onSuccess: (selection) => selection
  })
)
