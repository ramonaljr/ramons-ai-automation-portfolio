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
  if grep -q '^mcp_servers:' "$cfg"; then
    echo "$p: config.yaml already has mcp_servers, skipped (edit by hand)"
    continue
  fi
  has_token=0
  [[ -f "$env" ]] && grep -q '^MISSION_CONTROL_AGENT_TOOLS_TOKEN=' "$env" && has_token=1
  if (( DRY )); then
    echo "$p: would back up config.yaml and .env, append mcp_servers.mission_control_tools (10 tools)$( ((has_token)) && echo ', token already in .env' || echo ', add token to .env')"
    continue
  fi
  cp -p "$cfg" "$cfg.bak-$STAMP"
  [[ -f "$env" ]] && cp -p "$env" "$env.bak-$STAMP"
  printf '%s\n' "$BLOCK" >> "$cfg"
  if (( ! has_token )); then
    printf 'MISSION_CONTROL_AGENT_TOOLS_TOKEN=%s\n' "$(tr -d '\r\n' < "$TOKEN_FILE")" >> "$env"
  fi
  echo "$p: attached (backups *.bak-$STAMP)"
done
(( DRY )) && echo "dry run: nothing changed"
exit 0
