#!/usr/bin/env bash
# Stage the packed arm outside the checkout; Vitest owns both temporary Pi homes.
set -euo pipefail
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
pnpm pack --ignore-scripts --pack-destination "$stage"
archives=("$stage"/*.tgz)
[[ ${#archives[@]} -eq 1 && -f ${archives[0]} ]]
LATITUDE_ARCHIVE="${archives[0]}" vitest run --mode install
