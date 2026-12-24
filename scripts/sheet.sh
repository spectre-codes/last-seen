#!/usr/bin/env bash
# Tiles frames into one contact sheet: scripts/sheet.sh out.jpg <columns> <tile width> a.png b.png ...
out="$1"; cols="$2"; w="$3"; shift 3
n=$#; rows=$(( (n + cols - 1) / cols )); args=(); for f in "$@"; do args+=(-i "$f"); done
f=""; for ((i=0;i<n;i++)); do f+="[$i:v]scale=$w:-2[s$i];"; done
if ((n==1)); then ffmpeg -loglevel error -y "${args[@]}" -vf "scale=$w:-2" -q:v 3 "$out"; exit; fi
for ((i=0;i<n;i++)); do f+="[s$i]"; done
lay=""; for ((i=0;i<n;i++)); do c=$((i%cols)); r=$((i/cols)); x=0; y=0; for ((k=0;k<c;k++)); do x="$x+w0"; done; for ((k=0;k<r;k++)); do y="$y+h0"; done; lay+="${x}_${y}|"; done
ffmpeg -loglevel error -y "${args[@]}" -filter_complex "${f}xstack=inputs=$n:layout=${lay%|}:fill=black" -q:v 3 -frames:v 1 "$out"
