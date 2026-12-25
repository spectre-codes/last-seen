#!/usr/bin/env bash
# Frames from the whole story, three browsers at once, laid out on three sheets for a quick look.
# Usage: scripts/look.sh <outDir> <WxH> "<marks>" "<marks>" "<marks>"   (marks as in scripts/film.mjs)
cd "$(dirname "$0")/.."
out="$1"; size="$2"; shift 2; rm -rf "$out"; mkdir -p "$out"; n=0
for m in "$@"; do n=$((n+1)); node scripts/film.mjs "$out/$n" "$size" square "$m" "quality=high${HASH:-}" > "$out/$n.log" 2>&1 & done; wait
grep -hi "error\|gave up" "$out"/*.log | head
for i in $(seq "$n"); do montage "$out/$i"/*.png -tile 3x -geometry 640x360+3+3 "$out/$i.jpg" & done; wait
