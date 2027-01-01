# Latitude

**Give your agent room to think.**

Latitude is a Pi extension that replaces the stock instructions with a [short prompt](docs/reference/latitude.md). When it recognizes active [Freehand](https://github.com/shovon/pi-freehand-memory), it also supplies [context management guidance](docs/reference/context-management.md). Latitude doesn't write transcripts, add tools or manage compaction.

**Development preview, not an npm release.** The companion has passed synthetic provider, lifecycle and installation checks. A [small Astra xhigh pilot](docs/astra-pilot.md) also exercised real model-initiated cleanups. We haven't established whether it improves task quality or long-session recall. See [evidence and limitations](docs/research.md) and the [release milestone](https://github.com/klittle32/pi-latitude/milestone/5).

## Try the preview

The following Git revision was tested with Pi 1.12.0, Node 26.15.1 and npm 11.21.3 as Pi's installer. Use a disposable Pi home and project for experiments. Install Freehand separately if you want working memory. No project instructions or special launch command are required.

```sh
pi install git:github.com/klittle32/pi-latitude@cb757ba2394159330f7270ec863fec1d64c195f7
pi
```

Use `/latitude` to inspect the current decision. Before the first request the result is pending. `/latitude prompt` and `/latitude policy` show only what Latitude contributes. A custom prompt or `SYSTEM.md` takes precedence. Pi's custom prompt path drops stock tool **prose**, not executable tools.

- `pi --latitude-off` leaves Pi and its other extensions alone.
- `pi --latitude-profile default` keeps Pi's base and allows the policy when Freehand is active.
- Without a recognized meter, the short prompt omits the meter claim and no policy is added. The tested peer is Freehand 0.1.0 at `1c20dc9`, in either load order.

To remove this preview, run `pi remove git:github.com/klittle32/pi-latitude@cb757ba2394159330f7270ec863fec1d64c195f7` and restart Pi. This does not remove Freehand. See [configuration and troubleshooting](docs/configuration.md).

## Development

The project standard is [100% Effect v4](docs/agents/effect-guidance.md), including domain operations, tests and engineering gates. Use Node 26 and the pnpm version in `package.json`. Run `pnpm install --frozen-lockfile` and `pnpm verify`. No model credentials needed. `pnpm smoke:install` additionally exercises packed and Git installation with public package downloads. See the [verification skill](.agents/skills/verify-latitude/SKILL.md).

- [Handoff](docs/handoff.md) · [Philosophy](docs/philosophy.md) · [Specification](docs/specification.md)
- [Effect architecture](docs/architecture.md) · [Contributor rules](AGENTS.md) · [Freehand roadmap](docs/integration.md)

[MIT](LICENSE)
