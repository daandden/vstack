#!/usr/bin/env bash
set -euo pipefail

fig=${1:?Usage: flow-reader-render.sh <verified .fig> <new export directory> <node id> ...}
out=${2:?Provide a new export directory}
shift 2
[[ $# -gt 0 && -f $fig ]]
: "${FLOW_READER_FONT_DIR:?Set FLOW_READER_FONT_DIR to the directory containing the three required local faces}"
export FLOW_READER_FONT_DIR OPENPENCIL_ENTRY
OPENPENCIL_ENTRY=$(realpath "$(command -v openpencil)")
mkdir "$out"
preload=$(realpath "$(dirname "$0")/flow-reader-fonts.mjs")
node --import "$preload" "$OPENPENCIL_ENTRY" --version > "$out/version.txt"
for id; do
  if [[ ! $id =~ ^115860862:[0-9]+$ ]]; then
    printf 'design-render: invalid frame node ID: %s\n' "$id" >&2
    exit 2
  fi
  if ! node --import "$preload" "$OPENPENCIL_ENTRY" export "$fig" --node "$id" \
    -f png --font-policy strict -o "$out/${id#*:}.png" > "$out/${id#*:}.log" 2>&1; then
    printf 'design-render: strict export failed for %s; see %s/%s.log\n' "$id" "$out" "${id#*:}" >&2
    exit 1
  fi
  test -s "$out/${id#*:}.png"
done
