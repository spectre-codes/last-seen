#!/usr/bin/env bash
# Records the film that plays where the live picture cannot: public/film.mp4, H.264, no sound, at most 15 MB.
# It is the live app itself with ?record=1, drawn picture by picture. Needs the dev server and ffmpeg.
# Usage: scripts/fallback.sh [out.mp4] [WxH] [from s] [to s] [browsers at once]
set -e
cd "$(dirname "$0")/.."
out="${1:-public/film.mp4}"; size="${2:-1280x720}"; from="${3:-0}"; to="${4:-92}"; jobs="${5:-3}"; fps=30
dir="$(mktemp -d)"; pids=()
for ((j=0;j<jobs;j++)); do
  a=$(python3 -c "print($from+($to-$from)*$j/$jobs)"); z=$(python3 -c "print($from+($to-$from)*($j+1)/$jobs)")
  QUERY="record=1${QUERY:+&$QUERY}" node scripts/record.mjs frames "$dir" "$size" "$fps" "$a" "$z" & pids+=($!)
done
for p in "${pids[@]}"; do wait "$p"; done
n=$(ls "$dir" | wc -l); first=$(ls "$dir" | head -1 | sed 's/^0*\([0-9]\)/\1/; s/\.jpg//')
# As many bits as fit into 14 MB, but never more than the picture needs.
rate=$(python3 -c "print(int(min(6e6, 14e6*8/($n/$fps))))")
ffmpeg -loglevel error -y -framerate "$fps" -start_number "$first" -i "$dir/%05d.jpg" -an -vf scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p -c:v libopenh264 -b:v "$rate" -maxrate "$((rate*2))" -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart "$out"
echo "$out: $n pictures, $((n/fps)) s, $(stat -c %s "$out") bytes, frames in $dir"
[ "$(stat -c %s "$out")" -le 15000000 ] || { echo "over 15 MB"; exit 1; }
