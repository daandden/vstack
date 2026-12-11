#!/usr/bin/env bash
set -euo pipefail

id=VP7pXWuiLQ4stlvw3Gox2c0Wo2
expected=d2f6746abd8ce1a4b312ac41033f0a0fc24183bd075370871098584a7c29d9a1
step="design-baseline: PikPak file $id"
out=${1:?Usage: flow-reader-baseline.sh <new .fig path> [--approved-saved-login]}
case ${2-} in
  '')
    if [[ -z ${PIKPAK_TOKEN:-} ]]; then
      printf '%s: missing PIKPAK_TOKEN\n' "$step" >&2
      exit 1
    fi
    ;;
  --approved-saved-login) unset PIKPAK_TOKEN ;;
  *) printf '%s: unknown credential mode\n' "$step" >&2; exit 2 ;;
esac
if [[ $# -gt 2 || -e $out || -L $out ]]; then
  printf '%s: provide a new output path\n' "$step" >&2
  exit 2
fi
part=$(mktemp -d "$(dirname "$out")/.flow-baseline-XXXXXX")
trap 'rm -r -- "$part"' EXIT
if ! pikpak download "$id" -o "$part/agreed.fig" >/dev/null 2>&1; then
  printf '%s: download failed; check the CLI, connectivity, and approved credential\n' "$step" >&2
  exit 1
fi
read -r actual _ < <(shasum -a 256 "$part/agreed.fig")
if [[ $actual != "$expected" ]]; then
  printf '%s: SHA-256 mismatch; expected %s, got %s\n' "$step" "$expected" "$actual" >&2
  exit 1
fi
ln "$part/agreed.fig" "$out"
printf '%s: SHA-256 %s\n' "$step" "$actual"
