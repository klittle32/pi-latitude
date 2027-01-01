# Configuration and inspection

Latitude uses Pi's CLI flags, not a configuration file or environment variables. Install the [Git preview](../README.md#try-the-preview) and install Freehand separately if desired. No npm release has been published.

| First matching condition                                           | Base                  | Latitude policy |
| ------------------------------------------------------------------ | --------------------- | --------------- |
| `--latitude-off`                                                   | untouched             | none            |
| Invalid profile                                                    | untouched; diagnostic | none            |
| Existing forced prompt                                             | untouched             | none            |
| Existing custom prompt, including `--system-prompt` or `SYSTEM.md` | untouched             | none            |
| `--latitude-profile default`                                       | stock Pi              | only if active  |
| `--latitude-profile latitude` or no flag                           | Latitude              | only if active  |

`default` keeps the Pi base while testing policy alone. `--latitude-off` disables both changes, not Freehand. Existing project instructions always remain in place, even with Latitude off. With the Latitude profile and no confirmed meter, use the meter-free variant. Unknown values are not silently coerced. A later extension may still change the final prompt; report only what can be verified.

In interactive Pi, `/latitude` and `/latitude status` report the requested profile, source, effective base, memory signal, policy decision and reason. `/latitude prompt` and `/latitude policy` show only Latitude's text, or explain why it was skipped. These are UI notifications, not a print-mode reporting API.

## Troubleshooting

- **Pending:** start a normal turn. Status resets on session replacement. It describes Latitude's most recent decision, not the final output of later extensions.
- **Effective: custom or forced:** check `--system-prompt`, `SYSTEM.md` and other extensions. Even an empty explicit choice is respected.
- **Memory: inactive or unknown:** a section is missing, disabled, stale or not recognized. Check the peer revision and `--freehand-off`. Don't create a transcript or paste meter instructions to simulate activation. The tested peer works in both orders.
- **Policy: duplicate or conflict:** existing guidance takes precedence. Latitude compares whole policy lines, tolerating CRLF and trailing whitespace, and never overwrites a conflicting heading or an occupied section.
- **Invalid profile or asset error:** Pi reports the problem without partial prompt changes. Correct the value or reinstall the package and reload Pi. `--latitude-off` takes priority even over an invalid profile.
- **Installer:** verification used Pi's default npm installer. An alternate pnpm installer can conflict with Pi's peer-install settings under a frozen lockfile; it isn't a tested distribution path.
