# Keeping the Effect reference in sync

At scaffolding, select the latest stable Effect v4, pin its exact version in `dependencies` and verify the matching upstream tag. Use a **squashed Git subtree**, not a submodule: a plain clone should include the reference. From a clean committed tree, set `version` to the exact pinned version and use the appropriate command:

```sh
# First import only
git subtree add --prefix=.repos/effect https://github.com/Effect-TS/effect.git "effect@$version" --squash
# Subsequent upgrades only
git subtree pull --prefix=.repos/effect https://github.com/Effect-TS/effect.git "effect@$version" --squash
```

Verify `LLMS.md` exists and `packages/effect/package.json` matches the installed version. Keep the pin, lockfile, reference update and compatibility checks in the same review. Preserve upstream license notices. Exclude `.repos/` from lint, formatting, test discovery, compiler inputs, package contents and workspaces. Never patch or import reference files. CI should catch version drift and accidental packaging.
