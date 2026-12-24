#!/usr/bin/env bash
# Renders both videos: ./build.sh [workers]. Finished pieces in out/ are kept, so a stopped build picks up where it left off.
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p out
frames=1395 piece=93
python3 sound.py out/track.wav
for s in "1920 1080 wide" "1080 1920 tall"; do
  read -r w h n <<<"$s"
  for ((f = 0; f < frames; f += piece)); do printf '%s %s %s %04d %d\n' "$w" "$h" "$n" "$f" $((f + piece < frames ? f + piece : frames)); done
done | xargs -P "${1:-4}" -L 1 bash -c 'p=out/$2-$3; [ -f "$p.mkv" ] || { node render.js video $0 $1 "$p.part.mkv" $((10#$3)) $4 && mv "$p.part.mkv" "$p.mkv"; }'
for n in wide tall; do
  for p in out/"$n"-????.mkv; do echo "file '$(basename "$p")'"; done > "out/$n.txt"
  enc() { ffmpeg -v error -y -f concat -safe 0 -i "out/$n.txt" -i out/track.wav -c:v libx264 -preset slow -pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 -vf "$2scale=out_color_matrix=bt709:out_range=tv" -c:a aac -b:a 192k -movflags +faststart -shortest "${@:3}" "out/crip-$n$1.mp4"; }
  enc "" "" -crf 18
done
