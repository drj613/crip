#!/usr/bin/env bash
# Renders both videos: ./build.sh [workers]. Finished pieces in out/ are kept, so a stopped build picks up where it left off.
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p out
frames=1575 piece=93
python3 sound.py out/track.wav
for s in "1920 1080 wide" "1080 1920 tall"; do
  read -r w h n <<<"$s"
  for ((f = 0; f < frames; f += piece)); do printf '%s %s %s %04d %d\n' "$w" "$h" "$n" "$f" $((f + piece < frames ? f + piece : frames)); done
done | xargs -P "${1:-4}" -L 1 bash -c 'p=out/$2-$3; [ -f "$p.mkv" ] || { node render.js video $0 $1 "$p.part.mkv" $((10#$3)) $4 && mv "$p.part.mkv" "$p.mkv"; }'
# crip-<shape>.mp4 is full size, about 30 MB. crip-<shape>-small.mp4 is 720p and under 10 MB, GitHub's limit for a video in a README.
for n in wide tall; do
  for p in out/"$n"-????.mkv; do echo "file '$(basename "$p")'"; done > "out/$n.txt"
  size=1280:720; [ "$n" = wide ] || size=720:1280
  in=(ffmpeg -v error -y -f concat -safe 0 -i "out/$n.txt" -i out/track.wav)
  x264=(-c:v libx264 -pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709) bt709=out_color_matrix=bt709:out_range=tv
  small=(-vf "scale=$size:flags=area:$bt709" "${x264[@]}" -preset slow -b:v 1220k -maxrate 4M -bufsize 6M -passlogfile "out/$n")
  "${in[@]}" -vf "scale=$bt709" "${x264[@]}" -preset medium -crf 25 -c:a aac -b:a 192k -movflags +faststart "out/crip-$n.mp4"
  "${in[@]}" "${small[@]}" -pass 1 -an -f null -
  "${in[@]}" "${small[@]}" -pass 2 -c:a aac -b:a 128k -movflags +faststart "out/crip-$n-small.mp4"
done
