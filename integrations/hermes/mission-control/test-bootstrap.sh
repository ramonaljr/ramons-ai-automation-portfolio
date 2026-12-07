#!/usr/bin/env bash
set -euo pipefail

HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
BOOTSTRAP="$HERE/bootstrap.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

mock="$tmp/hermes"
cat > "$mock" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
mkdir -p "$HERMES_HOME"
printf '%s\n' "$*" >> "$HERMES_HOME/commands.log"
case "$1 $2" in
  "profile create")
    name=$3
    mkdir -p "$HERMES_HOME/profiles/$name"
    printf 'generated profile identity\n' > "$HERMES_HOME/profiles/$name/SOUL.md"
    ;;
  "kanban boards")
    [[ "$3" == create ]] || exit 3
    mkdir -p "$HERMES_HOME/kanban/boards/$4"
    ;;
  *) exit 4 ;;
esac
MOCK
chmod +x "$mock"

home="$tmp/hermes-home"
nofooter="$tmp/no-footer.md"
printf 'Some identity text without the safety line.\n' > "$nofooter"

dry="$("$BOOTSTRAP" --home "$home" --hermes "$mock" --dry-run)"
[[ ! -e "$home/profiles" ]]
[[ ! -e "$home/kanban" ]]
[[ "$dry" == *"CREATE profile nash"* ]]
[[ "$dry" == *"CREATE board ramon-mission-control"* ]]

HERMES_HOME="$home" "$BOOTSTRAP" --home "$home" --hermes "$mock" --apply
[[ "$(wc -l < "$home/commands.log" | tr -d ' ')" == 6 ]]
for profile in nash miku sales-revenue-ops delivery-client-ops finance-back-office; do
  [[ -s "$home/profiles/$profile/SOUL.md" ]]
  [[ "$(cat "$home/profiles/$profile/SOUL.hermes-generated.md")" == 'generated profile identity' ]]
  ! cmp -s "$home/profiles/$profile/SOUL.md" "$home/profiles/$profile/SOUL.hermes-generated.md"
done
[[ -d "$home/kanban/boards/ramon-mission-control" ]]
grep -Fq -e '--no-credentials --no-skills --no-alias' "$home/commands.log"

# Existing profiles and their instructions are preserved; only the missing board is created.
printf 'user-owned instructions\n' > "$home/profiles/nash/SOUL.md"
before="$(cat "$home/profiles/nash/SOUL.md")"
second="$("$BOOTSTRAP" --home "$home" --hermes "$mock" --apply)"
after="$(cat "$home/profiles/nash/SOUL.md")"
[[ "$before" == "$after" ]]
[[ "$second" == *"SKIP profile nash"* ]]
[[ "$(wc -l < "$home/commands.log" | tr -d ' ')" == 6 ]]

extended="$( "$BOOTSTRAP" --home "$home" --hermes "$mock" --extended-roster --apply )"
[[ "$extended" == *"SKIP profile nash"* ]]
[[ "$extended" == *"CREATE profile marketing"* ]]
[[ "$(wc -l < "$home/commands.log" | tr -d ' ')" == 11 ]]
for profile in marketing qa engineering-data client-success operations; do
  [[ -s "$home/profiles/$profile/SOUL.md" ]]
done

# A prefix creates separate profiles beside an existing live profile of the same role name.
phome="$tmp/prefixed-home"
mkdir -p "$phome/profiles/nash"
printf 'live bot\n' > "$phome/profiles/nash/SOUL.md"
prefixed="$("$BOOTSTRAP" --home "$phome" --hermes "$mock" --prefix mc- --apply)"
[[ "$prefixed" == *"CREATE profile mc-nash"* ]]
for profile in mc-nash mc-miku mc-sales-revenue-ops mc-delivery-client-ops mc-finance-back-office; do
  [[ -s "$phome/profiles/$profile/SOUL.md" ]]
done
[[ "$(cat "$phome/profiles/nash/SOUL.md")" == 'live bot' ]]
! "$BOOTSTRAP" --home "$phome" --hermes "$mock" --prefix ../ --dry-run 2>/dev/null

help_text="$("$BOOTSTRAP" --help)"
[[ "$help_text" == *"--extended-roster"* ]]
[[ "$help_text" == *"Full 10-role provisioning"* ]]
[[ "$help_text" == *"MISSION_CONTROL_HERMES_TOOL_POLICY=read_only_tools"* ]]

# Full 10-role dry run plans all 10 profiles in one pass without creating files.
full_home="$tmp/full-home"
full_dry="$("$BOOTSTRAP" --home "$full_home" --hermes "$mock" --extended-roster --dry-run)"
[[ ! -e "$full_home/profiles" ]]
for profile in nash miku sales-revenue-ops delivery-client-ops finance-back-office marketing qa engineering-data client-success operations; do
  [[ "$full_dry" == *"CREATE profile $profile"* ]]
done

# --agent provisions exactly one mc-* profile from a role file: dry-run by default, create-missing-only.
role="$tmp/research-desk.md"
printf 'You are the Research Desk. Answer only from supplied sources.\n\nThis identity file grants no write tools or external access.\n' > "$role"
ahome="$tmp/agent-home"
mkdir -p "$ahome/profiles/nash" "$ahome/profiles/default"
printf 'live bot\n' > "$ahome/profiles/nash/SOUL.md"
printf 'live default\n' > "$ahome/profiles/default/SOUL.md"

refuses() {
  # refuses <expected message part> <args...>: exits 2 with that reason and writes nothing.
  local expected=$1 status=0 out; shift
  out="$("$BOOTSTRAP" --home "$ahome" --hermes "$mock" "$@" 2>&1)" || status=$?
  [[ "$status" -eq 2 ]] || { echo "FAIL: expected exit 2 for: $* (got $status)" >&2; exit 1; }
  [[ "$out" == *"$expected"* ]] || { echo "FAIL: wrong reason for: $*: $out" >&2; exit 1; }
  [[ ! -e "$ahome/commands.log" ]] || { echo "FAIL: ran Hermes for: $*" >&2; exit 1; }
}
refuses "without --prefix mc-" --agent research-desk --role-file "$role" --apply
refuses "without --prefix mc-" --agent research-desk --prefix ab- --role-file "$role" --apply
refuses "live chat profile" --agent default --prefix mc- --role-file "$role" --apply
refuses "live chat profile" --agent nash --prefix mc- --role-file "$role" --apply
refuses "--agent must be lowercase" --agent 'Bad_Slug' --prefix mc- --role-file "$role" --apply
refuses "--agent must be lowercase" --agent '../x' --prefix mc- --role-file "$role" --apply
refuses "pass --role-file" --agent research-desk --prefix mc- --apply
refuses "last line must be" --agent research-desk --prefix mc- --role-file "$nofooter" --apply
refuses "cannot be combined" --agent qa --prefix mc- --extended-roster --apply
refuses "only valid with --agent" --prefix mc- --role-file "$role" --apply

adry="$("$BOOTSTRAP" --home "$ahome" --hermes "$mock" --prefix mc- --agent research-desk --role-file "$role")"
[[ ! -e "$ahome/profiles/mc-research-desk" ]]
[[ ! -e "$ahome/commands.log" ]]
[[ "$adry" == *"Mode: dry-run"* ]]
[[ "$adry" == *"CREATE profile mc-research-desk"* ]]
[[ "$adry" != *"board"* ]]

"$BOOTSTRAP" --home "$ahome" --hermes "$mock" --prefix mc- --agent research-desk --role-file "$role" --apply >/dev/null
[[ "$(wc -l < "$ahome/commands.log" | tr -d ' ')" == 1 ]]
grep -Fq -e 'profile create mc-research-desk --no-credentials --no-skills --no-alias' "$ahome/commands.log"
cmp -s "$ahome/profiles/mc-research-desk/SOUL.md" "$role"
[[ ! -e "$ahome/kanban" ]]
[[ ! -e "$ahome/profiles/mc-nash" ]]
[[ "$(cat "$ahome/profiles/nash/SOUL.md")" == 'live bot' ]]
[[ "$(cat "$ahome/profiles/default/SOUL.md")" == 'live default' ]]

# Create missing only: a second run skips, an edited identity is never overwritten.
printf 'edited by owner\n' > "$ahome/profiles/mc-research-desk/SOUL.md"
askip="$("$BOOTSTRAP" --home "$ahome" --hermes "$mock" --prefix mc- --agent research-desk --role-file "$role" --apply)"
[[ "$askip" == *"SKIP profile mc-research-desk"* ]]
[[ "$(cat "$ahome/profiles/mc-research-desk/SOUL.md")" == 'edited by owner' ]]
[[ "$(wc -l < "$ahome/commands.log" | tr -d ' ')" == 1 ]]

# A built-in role needs no role file and uses roles/<role>.md.
"$BOOTSTRAP" --home "$ahome" --hermes "$mock" --prefix mc- --agent qa --apply >/dev/null
cmp -s "$ahome/profiles/mc-qa/SOUL.md" "$HERE/roles/qa.md"
[[ "$(wc -l < "$ahome/commands.log" | tr -d ' ')" == 2 ]]

help_agent="$("$BOOTSTRAP" --help)"
[[ "$help_agent" == *"--agent SLUG"* ]]
[[ "$help_agent" == *"--role-file PATH"* ]]

echo "Hermes bootstrap mock tests passed."
