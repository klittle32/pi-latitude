# Latitude

**Give your agent room to think.**

Latitude is a planned Pi extension for agents that manage their own working context. It replaces Pi's default instructions with a short prompt. When [Freehand](https://github.com/shovon/pi-freehand-memory) is active, it also tells the agent when to reclaim space and what to preserve.

**Status: development scaffold. The Pi entry point is intentionally inert.** No installable release yet. Follow the [milestones](https://github.com/klittle32/pi-latitude/milestones) or [implementation issues](https://github.com/klittle32/pi-latitude/issues).

## What changes for the user?

Today the reference setup requires a custom prompt file, project instructions and Freehand. The v1 goal is to install Latitude once alongside Freehand, then run `pi` in any project. No project edits, no special launch command. `/latitude` will explain what's active; `--latitude-off` will leave Pi and the other extensions alone.

Latitude v1 supplies guidance. Freehand owns the meter, transcript, validation, recovery and compaction behavior. Without Freehand, Latitude must not imply those capabilities exist. A [later integration phase](docs/integration.md) will explore providing both in one install after the companion has proved itself.

## Development

Read the [session handoff](docs/handoff.md) first. Use Node 26 and the pnpm version in `package.json`. Run `pnpm install --frozen-lockfile` and `pnpm verify`. No credentials or live model needed. See [verification tiers](.agents/skills/verify-latitude/SKILL.md).

## Start here

- [Philosophy](docs/philosophy.md) · [Specification and acceptance criteria](docs/specification.md)
- [Configuration and CLI](docs/configuration.md) · [Effect architecture](docs/architecture.md) · [Contributor rules](AGENTS.md)
- [Reference prompt](docs/reference/latitude.md) · [Reference policy](docs/reference/context-management.md)
- [Evidence and evaluation plan](docs/research.md) · [Freehand integration roadmap](docs/integration.md)

[MIT](LICENSE)
