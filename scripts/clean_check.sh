#!/usr/bin/env bash
# Clones a repo fresh, installs, tests, builds, and opens the build in a clean Chrome profile.
# Usage: scripts/clean_check.sh <repo path or URL> <empty work dir>
set -euo pipefail
work="$2/clone"
git clone -q "$1" "$work"
cd "$work"
npm ci --silent
npm test --silent 2>&1 | grep -E 'Tests|Test Files' &
npm run build --silent 2>&1 | tail -4 &
wait
node scripts/open_build.mjs "$2/clean.png"
