#!/usr/bin/env bash
# Captures several parts of the story at once and tiles them.
# Usage: scripts/strip.sh out.jpg <WxH> <how> <query> "marks" "marks" ...
out="$1"; size="$2"; how="$3"; query="$4"; shift 4
tmp="$(mktemp -d "$(dirname "$out")/strip.XXXX")"; i=0
for m in "$@"; do i=$((i+1)); timeout 70 node "$(dirname "$0")/film.mjs" "$tmp/$i" "$size" "$how" "$m" "$query" | grep -v -- '->' & done; wait
"$(dirname "$0")/sheet.sh" "$out" "${COLS_:-3}" "${W_:-640}" "$tmp"/*/*.png
echo "$tmp"
