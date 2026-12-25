#!/usr/bin/env bash
# Films the whole story, three pieces at once, with the sound of a separate live run laid under it.
# Usage: scripts/rough.sh out.mp4 <WxH> <fps> <length s>
set -e
cd "$(dirname "$0")/.."
out="$1"; size="$2"; fps="$3"; len="$4"
dir="$(dirname "$out")/frames"; rm -rf "$dir"; mkdir -p "$dir"; pids=()
for j in 0 1 2; do
  node scripts/record.mjs frames "$dir" "$size" "$fps" "$(python3 -c "print($len*$j/3)")" "$(python3 -c "print($len*($j+1)/3)")" & pids+=($!)
done
for p in "${pids[@]}"; do wait "$p"; done
node scripts/record.mjs sound "$dir/sound.webm" | tee "$dir/marks.json"
# The live run is a hair longer or shorter than the drawn one. The page's own clock ties them: both start at 0.
ffmpeg -loglevel error -y -framerate "$fps" -i "$dir/%05d.jpg" -i "$dir/sound.webm" -map 0:v -map 1:a -vf scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p -c:v libopenh264 -b:v 12M -maxrate 20M -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 -c:a aac -b:a 160k -shortest -movflags +faststart "$out"
echo "$out: $(ls "$dir"/*.jpg | wc -l) frames"
