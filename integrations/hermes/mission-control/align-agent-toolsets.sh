#!/usr/bin/env bash
# Line up every mc-* Hermes profile with the one profile the worker already accepts.
#
# Mission Control's worker refuses a profile whose API toolsets include anything its tool policy does
# not allow (it shows as "tools_enabled"). On Dec 11 only mc-delivery-client-ops passed. This script
# compares each other mc-* profile's config.yaml with that reference profile and, only with --apply,
# replaces it with a copy of the reference after a timestamped backup.
#
# It touches only $PROFILES/mc-*/config.yaml. It never touches default, nash, Ito Miku or any profile
# without the mc- prefix, never reads or copies a .env file, and never restarts the gateway.
#
# Usage:
#   align-agent-toolsets.sh                 dry run: print each profile's difference from the reference
#   align-agent-toolsets.sh --apply         back up and copy the reference config.yaml to each profile
#   align-agent-toolsets.sh --reference mc-<slug>   use another passing profile as the reference
#   PROFILES=/path/to/profiles align-agent-toolsets.sh   profiles folder (default below)
set -euo pipefail

PROFILES=${PROFILES:-/docker/hermes-agent/data/profiles}
REFERENCE=mc-delivery-client-ops
APPLY=0

while (($#)); do
  case "$1" in
    --apply) APPLY=1; shift ;;
    --reference)
      (($# >= 2)) || { echo "--reference needs a profile name" >&2; exit 2; }
      REFERENCE=$2; shift 2 ;;
    -h|--help) sed -n 2,18p "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

[[ "$REFERENCE" == mc-* ]] || { echo "The reference must be an mc- profile" >&2; exit 2; }
ref_cfg="$PROFILES/$REFERENCE/config.yaml"
[[ -f "$ref_cfg" ]] || { echo "Missing $ref_cfg (set PROFILES to the Hermes profiles folder)" >&2; exit 1; }

stamp=$(date +%Y%m%d-%H%M%S)
changed=0

for dir in "$PROFILES"/mc-*; do
  name=$(basename "$dir")
  [[ "$name" == mc-* && "$name" != "$REFERENCE" && -f "$dir/config.yaml" && ! -L "$dir/config.yaml" ]] || continue
  cfg="$dir/config.yaml"

  if cmp -s "$cfg" "$ref_cfg"; then
    echo "$name: already the same as $REFERENCE"
    continue
  fi

  echo "=== $name: differences from $REFERENCE (lines starting with + would be added)"
  diff -u "$cfg" "$ref_cfg" | sed -n '3,200p' || true

  if ((APPLY)); then
    cp -p "$cfg" "$cfg.bak-$stamp"
    cp "$ref_cfg" "$cfg"
    echo "$name: replaced (backup $cfg.bak-$stamp)"
    changed=$((changed + 1))
  fi
done

if ((APPLY)); then
  echo "Done: $changed profile(s) changed. Reload the mc- profiles as the Hermes docs describe (not 'hermes gateway restart'),"
  echo "then run: node integrations/hermes/mission-control/worker.mjs --check --report"
else
  echo "Dry run: nothing changed. Read the differences above, then run again with --apply."
fi
