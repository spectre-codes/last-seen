#!/usr/bin/env bash
# Films one stretch of the story, several pieces at once.
# Usage: scripts/clip.sh out.mp4 <WxH> <fps> <phase> <from s> <to s> <pieces> [query]      Example:
#   scripts/clip.sh /tmp/reveal.mp4 1280x720 30 climb 13 38 6 telling=passes
set -e
out="$1"; size="$2"; fps="$3"; phase="$4"; from="$5"; to="$6"; jobs="$7"; export QUERY="$8"
dir="$(mktemp -d "$(dirname "$out")/clip.XXXX")"; pids=()
total=$(python3 -c "print(round(($to-$from)*$fps))")
for ((j=0;j<jobs;j++)); do
  a=$((total*j/jobs)); z=$((total*(j+1)/jobs))
  node "$(dirname "$0")/record.mjs" clip "$dir" "$size" "$fps" "$phase" "$(python3 -c "print($from+$a/$fps)")" "$(python3 -c "print($from+$z/$fps)")" "$a" & pids+=($!)
done
for p in "${pids[@]}"; do wait "$p"; done
# The pictures are full range and films are not: without the conversion everything near black turns black.
ffmpeg -loglevel error -y -framerate "$fps" -i "$dir/%05d.jpg" -vf scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p -c:v libopenh264 -b:v 10M -maxrate 16M -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart "$out"
echo "$out: $(ls "$dir" | wc -l) of $total frames, kept in $dir"
