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

echo "Hermes bootstrap mock tests passed."
