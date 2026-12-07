#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

usage() {
  cat <<'EOF'
Provision the private Mission Control profiles (starter 5 or full 10-role roster) and dedicated Hermes Kanban board.

Usage:
  bootstrap.sh [--dry-run | --apply] [--extended-roster] [--prefix PREFIX] [--hermes PATH] [--home PATH]
  bootstrap.sh [--dry-run | --apply] --prefix mc- --agent SLUG [--role-file PATH] [--description TEXT]
               [--hermes PATH] [--home PATH]

By default this is a dry run. --apply creates only missing profiles and the
mission-control board. Existing profiles and boards are skipped and reported.
For new profiles, the generated SOUL.md is backed up before the role is applied.
The script does not install Hermes, enable tools, configure credentials, start
services, or switch the active board. Worker tool access defaults to
MISSION_CONTROL_HERMES_TOOL_POLICY=inference_only (all tools disabled), or
MISSION_CONTROL_HERMES_TOOL_POLICY=read_only_tools when strictly allowlisted
read-only research tools are enabled on the Hermes host.

Options:
  --dry-run       Show planned actions (default)
  --apply         Create missing profiles and board using Hermes CLI
  --extended-roster  Full 10-role provisioning: add Marketing, QA, Engineering & Data,
                     Client Success, and Operations alongside the starter 5 profiles
  --prefix PREFIX Name profiles PREFIX<role>, e.g. mc- for mc-nash on a host with other profiles.
                  Set the worker's MISSION_CONTROL_HERMES_PROFILE_PREFIX to the same value.
  --agent SLUG    Provision exactly one profile, named mc-SLUG, and nothing else (no board, no other roster
                  profile). Requires --prefix mc-. Refuses a name without the mc- prefix and the names
                  default and nash. Creates the profile only if missing and never overwrites an existing
                  one. A SLUG outside the built-in roster needs --role-file.
  --role-file PATH  Identity text for --agent (SOUL.md). It must end with the line "This identity file grants no
                  write tools or external access." (the Mission Control pack adds it); otherwise it is refused.
  --description TEXT  One-line profile description for --agent
  --hermes PATH   Hermes executable (default: hermes from PATH)
  --home PATH     Hermes home to inspect/use (default: HERMES_HOME or ~/.hermes)
  -h, --help      Show this help
EOF
}

mode=dry-run
extended_roster=false
prefix=
agent=
role_file_arg=
agent_description=
hermes_bin="$(command -v hermes || true)"
hermes_home="${HERMES_HOME:-${HOME:?HOME must be set}/.hermes}"

while (($#)); do
  case "$1" in
    --dry-run) mode=dry-run; shift ;;
    --apply) mode=apply; shift ;;
    --extended-roster) extended_roster=true; shift ;;
    --prefix)
      (($# >= 2)) || { echo "--prefix requires a value" >&2; exit 2; }
      [[ "$2" =~ ^([a-z0-9]+-)?$ ]] || { echo "--prefix must be lowercase letters or digits followed by a hyphen" >&2; exit 2; }
      prefix=$2; shift 2 ;;
    --agent)
      (($# >= 2)) || { echo "--agent requires a slug" >&2; exit 2; }
      agent=$2; shift 2 ;;
    --role-file)
      (($# >= 2)) || { echo "--role-file requires a path" >&2; exit 2; }
      role_file_arg=$2; shift 2 ;;
    --description)
      (($# >= 2)) || { echo "--description requires text" >&2; exit 2; }
      agent_description=$2; shift 2 ;;
    --hermes)
      (($# >= 2)) || { echo "--hermes requires a path" >&2; exit 2; }
      hermes_bin=$2; shift 2 ;;
    --home)
      (($# >= 2)) || { echo "--home requires a path" >&2; exit 2; }
      hermes_home=$2; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

if [[ "$hermes_home" != /* ]]; then
  hermes_home="$PWD/$hermes_home"
fi

# Avoid accidentally provisioning on a different host through a forwarded TUI gateway.
if [[ -n "${HERMES_TUI_GATEWAY_URL:-}" ]]; then
  echo "Refusing to run while HERMES_TUI_GATEWAY_URL is set; unset it to target the local Hermes home." >&2
  exit 2
fi

# Single-agent mode. Every refusal here happens before anything is read or written.
agent_safety_line='This identity file grants no write tools or external access.'
if [[ -n "$agent" ]]; then
  [[ "$agent" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] && ((${#agent} <= 40)) \
    || { echo "--agent must be lowercase letters, digits and hyphens, up to 40 characters" >&2; exit 2; }
  case "$agent" in
    default|nash) echo "Refusing --agent $agent: that name belongs to a live chat profile." >&2; exit 2 ;;
  esac
  [[ "$prefix" == mc- ]] || { echo "Refusing --agent without --prefix mc-: profile names must start with mc-." >&2; exit 2; }
  [[ "$extended_roster" == false ]] || { echo "--agent cannot be combined with --extended-roster" >&2; exit 2; }
  if [[ -n "$role_file_arg" ]]; then
    [[ -f "$role_file_arg" && ! -L "$role_file_arg" ]] || { echo "--role-file must be a regular file" >&2; exit 2; }
    tail -n 1 "$role_file_arg" | grep -Fq -- "$agent_safety_line" \
      || { echo "Refusing --role-file: its last line must be: $agent_safety_line" >&2; exit 2; }
  fi
elif [[ -n "$role_file_arg" || -n "$agent_description" ]]; then
  echo "--role-file and --description are only valid with --agent" >&2
  exit 2
fi

# Profiles are created with --no-credentials so each role can be bound to its own
# model tier and independent fallback provider credentials in $HERMES_HOME/profiles/<name>/:
#   - Fast/cheap tier (gather, triage, reviews): miku, marketing, qa, client-success, operations
#   - High-reasoning tier (route_plan, proposal, engineering-data): nash, sales-revenue-ops,
#     delivery-client-ops, finance-back-office, engineering-data
# Use separate fallback provider credentials per tier so a single provider 429 never halts all roles.
profiles=(nash miku sales-revenue-ops delivery-client-ops finance-back-office)
descriptions=(
  "Chief of Staff: routes priorities, coordinates durable assignments and handoffs, and escalates decisions to Ramon."
  "Executive Business Partner: prepares Ramon's evidence-based brief, surfaces exceptions, and presents decisions."
  "Sales and Revenue Operations: confirms deal scope, open commitments, and evidence for revenue handoffs."
  "Delivery and Client Operations: prepares and verifies kickoff checklists from approved scope and supplied inputs."
  "Finance and Back Office: flags billing milestones, discrepancies, and missing financial evidence."
)
roles=(nash miku sales delivery finance)
if [[ "$extended_roster" == true ]]; then
  profiles+=(marketing qa engineering-data client-success operations)
  descriptions+=(
    "Marketing: prepares grounded internal drafts, positioning reviews, and campaign briefs."
    "Quality Assurance: independently checks internal artifacts against explicit acceptance criteria."
    "Engineering and Data: reviews technical evidence, impact, verification, and recovery plans."
    "Client Success: prepares evidence-backed triage, health, and engagement summaries."
    "Operations: reviews internal recurring work, process gaps, and handoffs."
  )
  roles+=(marketing qa engineering-data client-success operations)
fi
if [[ -n "$agent" ]]; then
  builtin_role=
  case "$agent" in
    miku) builtin_role=miku ;;
    sales-revenue-ops) builtin_role=sales ;;
    delivery-client-ops) builtin_role=delivery ;;
    finance-back-office) builtin_role=finance ;;
    marketing|qa|engineering-data|client-success|operations) builtin_role=$agent ;;
  esac
  if [[ -n "$role_file_arg" ]]; then
    agent_role_file=$role_file_arg
  elif [[ -n "$builtin_role" ]]; then
    agent_role_file="$SCRIPT_DIR/roles/$builtin_role.md"
  else
    echo "--agent $agent is not in the built-in roster; pass --role-file." >&2
    exit 2
  fi
  profiles=("$agent")
  roles=("$builtin_role")
  descriptions=("${agent_description:-Mission Control agent $agent}")
  role_files=("$agent_role_file")
fi
board_slug=ramon-mission-control
board_home="$hermes_home/kanban/boards/$board_slug"

if [[ "$mode" == apply ]] && [[ -z "$hermes_bin" ]]; then
  echo "Hermes CLI was not found. Install or select it, then rerun with --hermes PATH." >&2
  exit 127
fi

hermes_cli() {
  # Do not pass ambient API tokens or the TUI gateway target into provisioning.
  env -i PATH="$PATH" HOME="$HOME" HERMES_HOME="$hermes_home" "$hermes_bin" "$@"
}

echo "Hermes home: $hermes_home"
echo "Mode: $mode"

for i in "${!profiles[@]}"; do
  name=$prefix${profiles[$i]}
  profile_home="$hermes_home/profiles/$name"
  if [[ -n "$agent" ]]; then
    role_file="${role_files[$i]}"
  else
    role_file="$SCRIPT_DIR/roles/${roles[$i]}.md"
  fi

  if [[ -e "$profile_home" || -L "$profile_home" ]]; then
    echo "SKIP profile $name: path already exists; existing profile and instructions preserved."
    continue
  fi

  echo "CREATE profile $name"
  if [[ "$mode" == apply ]]; then
    hermes_cli profile create "$name" \
      --no-credentials --no-skills --no-alias --description "${descriptions[$i]}"
    if [[ -e "$profile_home/SOUL.md" ]]; then
      install -m 600 "$profile_home/SOUL.md" "$profile_home/SOUL.hermes-generated.md"
    fi
    install -m 600 "$role_file" "$profile_home/SOUL.md"
    echo "WROTE $profile_home/SOUL.md"
  else
    printf '  hermes profile create %q --no-credentials --no-skills --no-alias --description %q\n' \
      "$name" "${descriptions[$i]}"
    printf '  install -m 600 %q %q/SOUL.md\n' "$role_file" "$profile_home"
  fi
done

if [[ -n "$agent" ]]; then
  :  # Single-agent mode never touches the board.
elif [[ -e "$board_home" ]]; then
  echo "SKIP board $board_slug: path already exists; board preserved."
else
  echo "CREATE board $board_slug (without switching the active board)"
  if [[ "$mode" == apply ]]; then
    hermes_cli kanban boards create "$board_slug" \
      --name "Ramon AI Automation" \
      --description "Private Mission Control durable work and handoffs"
  else
    printf '  hermes kanban boards create %q --name %q --description %q\n' \
      "$board_slug" "Ramon AI Automation" "Private Mission Control durable work and handoffs"
  fi
fi

if [[ "$mode" == dry-run ]]; then
  echo "Dry run complete. Review the plan, then rerun with --apply to provision."
else
  echo "Provisioning complete. No tools, credentials, services, or active-board setting were changed."
  echo "Worker defaults to MISSION_CONTROL_HERMES_TOOL_POLICY=inference_only; set MISSION_CONTROL_HERMES_TOOL_POLICY=read_only_tools only if read-only research tools are configured."
fi
