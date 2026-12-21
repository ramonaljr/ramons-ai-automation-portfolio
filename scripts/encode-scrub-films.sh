#!/usr/bin/env bash
# Encode case-study explainer films (public/films/*.mp4) into compact,
# silent, dense-GOP scroll-scrub reels modeled on scroll-craft/scripts/encode.sh.
#
# Each ~170-217s film is time-compressed to ~12s at 24fps (~288 frames) with
# keyframes every 8 frames (desktop) or 4 frames (mobile) so wheel scrubbing
# seeks instantaneously from a fetched Blob without waiting on sparse GOPs.
#
# Usage:
#   bash scripts/encode-scrub-films.sh                        # all 11 films
#   bash scripts/encode-scrub-films.sh ai-invoice-processing-approval  # one slug
set -euo pipefail

pick_ffmpeg() {
  local cand
  for cand in \
    "${SCROLLCRAFT_FFMPEG:-}" \
    "$(command -v ffmpeg 2>/dev/null || true)" \
    /opt/homebrew/bin/ffmpeg /usr/local/bin/ffmpeg /usr/bin/ffmpeg
  do
    [ -n "$cand" ] && [ -x "$cand" ] || continue
    if [ "$("$cand" -hide_banner -filters 2>/dev/null | wc -l)" -gt 200 ]; then
      echo "$cand"; return 0
    fi
  done
  echo "ERROR: no full ffmpeg build found." >&2
  exit 1
}

FFMPEG="$(pick_ffmpeg)"
FFPROBE="$(dirname "$FFMPEG")/ffprobe"
[ -x "$FFPROBE" ] || FFPROBE="$(command -v ffprobe)"

TARGET_DUR="${SCRUB_TARGET_DUR:-10.0}"
FPS="${SCRUB_FPS:-18}"
OUT_DIR="public/films/scrub"
mkdir -p "$OUT_DIR"

encode_one() {
  local in_file="$1"
  local slug
  slug="$(basename "$in_file" .mp4)"
  local dur
  dur="$("$FFPROBE" -v error -show_entries format=duration -of csv=p=0 "$in_file")"
  local speed
  speed="$(awk -v d="$dur" -v t="$TARGET_DUR" 'BEGIN { printf "%.6f", d / t }')"

  local out_d="${OUT_DIR}/${slug}.mp4"
  local out_m="${OUT_DIR}/${slug}-m.mp4"

  # Desktop master: 720p, -g 6, crf 25, silent, faststart
  "$FFMPEG" -y -hide_banner -loglevel error -i "$in_file" \
    -an \
    -vf "setpts=PTS/${speed},fps=${FPS},scale=-2:720:flags=lanczos,format=yuv420p" \
    -c:v libx264 -profile:v high -preset slow -crf "${SCRUB_CRF_DESKTOP:-25}" \
    -g 6 -keyint_min 6 -sc_threshold 0 \
    -movflags +faststart \
    "$out_d"

  # Mobile master: 480p, -g 4, crf 28, silent, faststart
  "$FFMPEG" -y -hide_banner -loglevel error -i "$in_file" \
    -an \
    -vf "setpts=PTS/${speed},fps=${FPS},scale=-2:480:flags=lanczos,format=yuv420p" \
    -c:v libx264 -profile:v high -preset slow -crf "${SCRUB_CRF_MOBILE:-28}" \
    -g 4 -keyint_min 4 -sc_threshold 0 \
    -movflags +faststart \
    "$out_m"

  local size_d size_m dur_d
  size_d="$(du -h "$out_d" | cut -f1)"
  size_m="$(du -h "$out_m" | cut -f1)"
  dur_d="$("$FFPROBE" -v error -show_entries format=duration -of csv=p=0 "$out_d")"
  echo "${slug}: desktop=${size_d} mobile=${size_m} dur=${dur_d}s speed=${speed}x"
}

if [ "$#" -gt 0 ]; then
  for slug in "$@"; do
    encode_one "public/films/${slug}.mp4"
  done
else
  for f in public/films/*.mp4; do
    encode_one "$f"
  done
fi
