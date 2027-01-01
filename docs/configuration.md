# Proposed configuration

After release, install with `pi install npm:pi-latitude` or `pi install git:github.com/klittle32/pi-latitude`. Install Freehand separately for working-memory features. No Latitude configuration file is required. The initial surface is CLI-only; parse through Effect Config and Schema using a provider backed by Pi's flag values.

| First matching condition                                           | Base                  | Latitude policy |
| ------------------------------------------------------------------ | --------------------- | --------------- |
| `--latitude-off`                                                   | untouched             | none            |
| Invalid profile                                                    | untouched; diagnostic | none            |
| Existing forced prompt                                             | untouched             | none            |
| Existing custom prompt, including `--system-prompt` or `SYSTEM.md` | untouched             | none            |
| `--latitude-profile default`                                       | stock Pi              | only if active  |
| `--latitude-profile latitude` or no flag                           | Latitude              | only if active  |

`default` keeps the Pi base while testing policy alone. `--latitude-off` disables both changes, not Freehand. Existing project instructions always remain in place, even with Latitude off. With the Latitude profile and no confirmed meter, use the meter-free variant. Unknown values are not silently coerced. A later extension may still change the final prompt; report only what can be verified.

Inspect with `/latitude`, `/latitude status`, `/latitude prompt`, or `/latitude policy`. For example, with no peer detected, status should distinguish “profile: latitude (meter-free)” from “policy: skipped (Freehand not confirmed)”. Disabling Latitude must not require uninstalling it.
