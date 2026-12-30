#!/usr/bin/env bash
# Attach the n8n "Mission Control · Agent Tools (MCP)" server to the 10 live Mission Control mc-* profiles.
# Touches only the allowlisted /docker/hermes-agent/data/profiles/mc-*/{config.yaml,.env}; never default, nash, or mc-demo-*.
# Usage: attach-agent-tools.sh [--dry-run]
# The bearer token is read from /root/mission-control/secrets/agent-tools-mcp.token and written only
# to each profile's .env (as MISSION_CONTROL_AGENT_TOOLS_TOKEN); config.yaml references ${...}.
set -euo pipefail

PROFILES=/docker/hermes-agent/data/profiles
TOKEN_FILE=/root/mission-control/secrets/agent-tools-mcp.token
URL=https://n8n.ramonvallejera.com/mcp/mission-control-agent-tools
DRY=0
[[ "${1:-}" == "--dry-run" ]] && DRY=1

[[ -s "$TOKEN_FILE" ]] || { echo "missing $TOKEN_FILE" >&2; exit 1; }
STAMP=$(date +%Y%m%d-%H%M%S)

BLOCK=$(cat <<EOF

mcp_servers:
  mission_control_tools:
    url: $URL
    headers:
      Authorization: "Bearer \${MISSION_CONTROL_AGENT_TOOLS_TOKEN}"
    timeout: 60
    tools:
      include:
        - crm_lookup
        - drive_search
        - drive_read
        - clickup_task_read
        - sheet_read
        - web_fetch
        - gmail_create_draft
        - sandbox_sheet_append
        - sandbox_doc_create
        - clickup_comment
EOF
)

LIVE_PROFILES=(
  mc-nash
  mc-miku
  mc-sales-revenue-ops
  mc-delivery-client-ops
  mc-finance-back-office
  mc-marketing
  mc-client-success
  mc-engineering-data
  mc-qa
  mc-operations
)

for p in "${LIVE_PROFILES[@]}"; do
  [[ "$p" == mc-* && "$p" != mc-demo-* ]] || continue
  dir="$PROFILES/$p"
  [[ -d "$dir" && -f "$dir/config.yaml" ]] || { echo "$p: missing profile dir/config.yaml, skipped"; continue; }
  cfg="$dir/config.yaml"; env="$dir/.env"
  has_mcp=0
  has_empty_api_server=0
  has_mc_toolset=0
  grep -q '^mcp_servers:' "$cfg" && has_mcp=1
  grep -qE '^  api_server:[[:space:]]*\[\][[:space:]]*$' "$cfg" && has_empty_api_server=1
  grep -qE '^[[:space:]]*-[[:space:]]*mission_control_tools[[:space:]]*$' "$cfg" && has_mc_toolset=1
  if (( has_mcp && has_mc_toolset )); then
    echo "$p: already attached, skipped"
    continue
  fi
  if (( has_mcp )); then
    echo "$p: config.yaml already has mcp_servers, skipped (edit by hand)"
    continue
  fi
  if (( ! has_empty_api_server && ! has_mc_toolset )); then
    echo "$p: unexpected platform_toolsets.api_server layout, skipped (edit by hand)"
    continue
  fi
  has_token=0
  [[ -f "$env" ]] && grep -q '^MISSION_CONTROL_AGENT_TOOLS_TOKEN=' "$env" && has_token=1
  if (( DRY )); then
    echo "$p: would back up config.yaml and .env, set platform_toolsets.api_server=[mission_control_tools], append mcp_servers.mission_control_tools (10 tools)$( ((has_token)) && echo ', token already in .env' || echo ', add token to .env')"
    continue
  fi
  cp -p "$cfg" "$cfg.bak-$STAMP"
  [[ -f "$env" ]] && cp -p "$env" "$env.bak-$STAMP"
  # Rewrite in place to preserve existing inode ownership and permissions for the hermes container user.
  python3 - "$cfg" "$BLOCK" <<'PY'
import re, sys

cfg_path, block = sys.argv[1], sys.argv[2]
with open(cfg_path, "r", encoding="utf-8") as f:
    text = f.read()

pattern = re.compile(r"^  api_server:[ \t]*\[\][ \t]*$", re.MULTILINE)
updated, count = pattern.subn("  api_server:\n    - mission_control_tools", text, count=1)
if count != 1:
    raise SystemExit(f"expected exactly 1 empty api_server entry in {cfg_path}, found {count}")
if not updated.endswith("\n"):
    updated += "\n"
updated += block + "\n"

with open(cfg_path, "w", encoding="utf-8") as f:
    f.write(updated)
PY
  if (( ! has_token )); then
    printf 'MISSION_CONTROL_AGENT_TOOLS_TOKEN=%s\n' "$(tr -d '\r\n' < "$TOKEN_FILE")" >> "$env"
    chmod 600 "$env"
  fi
  echo "$p: attached (backups *.bak-$STAMP)"
done
(( DRY )) && echo "dry run: nothing changed"
exit 0
