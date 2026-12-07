import { createHash } from 'node:crypto'

import { agentToolPolicyFor, approvedTools } from './agents'
import { isUuid } from './consults'

// The provisioning pack: one runnable bash script for the owner to read and run on the Hermes host.
// It carries the identity file, the bootstrap call (dry run by default), the MCP config fragment,
// the worker.env line and the verification commands. It never contains a secret: the profile key is
// generated on the host by the script and never printed. Provisioning stays an owner-run script;
// nothing in Mission Control reaches the Hermes host.

export const safetyFooter = 'This identity file grants no write tools or external access.'

export type PackSource = {
  agent: {
    id: string
    slug: string
    displayName: string
    department: string
    hermesProfile: string
    status: string
    modelTier: 'fast' | 'reasoning'
    toolPolicy: string
    toolAllowlist: string[]
    dailyTokenBudget: number | null
    dailyCostBudgetUsd: number | null
    configVersion: number
  }
  instructions: string
  instructionVersion: number
}

export type ProvisioningPack = {
  filename: string
  text: string
  hash: string
  sections: string[]
  configVersion: number
  instructionVersion: number
}

const approvedIds = new Set<string>(approvedTools.map(tool => tool.id))
const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/

export function parsePackSource(value: unknown): PackSource | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const agent = row.agent as Record<string, unknown> | undefined

  if (
    !agent ||
    typeof agent !== 'object' ||
    !isUuid(agent.id) ||
    typeof agent.slug !== 'string' ||
    !slugPattern.test(agent.slug) ||
    agent.slug.length > 40 ||
    agent.hermesProfile !== `mc-${agent.slug}` ||
    typeof agent.displayName !== 'string' ||
    typeof agent.department !== 'string' ||
    typeof agent.status !== 'string' ||
    !Array.isArray(agent.toolAllowlist) ||
    !agent.toolAllowlist.every(tool => typeof tool === 'string' && approvedIds.has(tool)) ||
    typeof row.instructions !== 'string' ||
    !Number.isSafeInteger(row.instructionVersion) ||
    !Number.isSafeInteger(agent.configVersion)
  ) {
    return null
  }

  const toolAllowlist = agent.toolAllowlist as string[]

  return {
    agent: {
      id: agent.id,
      slug: agent.slug,
      displayName: agent.displayName.slice(0, 80),
      department: agent.department.slice(0, 80),
      hermesProfile: agent.hermesProfile,
      status: agent.status,
      modelTier: agent.modelTier === 'fast' ? 'fast' : 'reasoning',
      toolPolicy: agentToolPolicyFor(toolAllowlist),
      toolAllowlist,
      dailyTokenBudget: typeof agent.dailyTokenBudget === 'number' ? agent.dailyTokenBudget : null,
      dailyCostBudgetUsd: typeof agent.dailyCostBudgetUsd === 'number' ? agent.dailyCostBudgetUsd : null,
      configVersion: agent.configVersion as number
    },
    instructions: row.instructions,
    instructionVersion: row.instructionVersion as number
  }
}

// SOUL.md text: the owner's instructions with the safety footer as the last line. bootstrap.sh
// refuses a role file that does not end with it.
export function buildRoleFile(instructions: string) {
  const body = instructions
    .replace(/\r\n?/g, '\n')
    .trim()
    .split('\n')
    .filter((line, index, lines) => !(line.trim() === safetyFooter && index === lines.length - 1))
    .join('\n')
    .trimEnd()

  return `${body}\n\n${safetyFooter}\n`
}

// Single-quote a value for bash.
export function shellQuote(value: string) {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

// The MCP server entry for the profile's config.yaml, limited to the agent's tools. No token value:
// it comes from the profile's .env at runtime. Null for an agent that has no tools.
export function buildConfigFragment(toolAllowlist: readonly string[]) {
  if (toolAllowlist.length === 0) return null

  return [
    'mcp_servers:',
    '  mission_control_tools:',
    '    url: "https://<your n8n host>/mcp/mission-control-agent-tools"',
    '    headers:',
    '      Authorization: "Bearer ${MISSION_CONTROL_AGENT_TOOLS_TOKEN}"',
    '    tools:',
    '      include:',
    ...toolAllowlist.map(tool => `        - ${tool}`)
  ].join('\n')
}

function envName(slug: string) {
  return `MISSION_CONTROL_HERMES_API_KEY_${slug.toUpperCase().replaceAll('-', '_')}`
}

// A heredoc delimiter that cannot occur as a line of the role file.
function heredocDelimiter(content: string, seed: string) {
  const lines = new Set(content.split('\n'))
  let delimiter = `MC_ROLE_${seed.slice(0, 12).toUpperCase()}`
  let attempt = 0

  while (lines.has(delimiter)) {
    attempt += 1
    delimiter = `MC_ROLE_${seed.slice(0, 12).toUpperCase()}_${attempt}`
  }

  return delimiter
}

export function buildProvisioningPack(source: PackSource): ProvisioningPack {
  const { agent } = source
  const slug = agent.slug
  const profile = agent.hermesProfile
  const role = buildRoleFile(source.instructions)
  const roleHash = createHash('sha256').update(role).digest('hex')
  const delimiter = heredocDelimiter(role, roleHash)
  const fragment = buildConfigFragment(agent.toolAllowlist)
  const description = shellQuote(`${agent.displayName} (${agent.department})`)
  const profileDir = `~/.hermes/profiles/${profile}`

  const sections = [
    `Identity file (roles/${slug}.md)`,
    'Bootstrap invocation (dry run by default)',
    'Profile API key (generated on the host, never printed)',
    fragment ? 'config.yaml MCP fragment' : 'config.yaml (no MCP server for this agent)',
    'worker.env line',
    'Verification commands'
  ]

  const lines = [
    '#!/usr/bin/env bash',
    `# Mission Control provisioning pack: ${slug} (configuration ${agent.configVersion}, instructions v${source.instructionVersion})`,
    '# It contains no secrets. Read it, then run it on the Hermes host from the repository root:',
    `#   bash provision-${slug}.sh            dry run (default): prints the plan and changes nothing`,
    `#   bash provision-${slug}.sh --apply    creates the profile if it is missing, never overwrites one`,
    '# It never restarts the Hermes gateway and never touches the default or nash profiles.',
    `# Model tier: ${agent.modelTier}. Set the profile's model and fallback on the host (see the README, per-department tiering).`,
    `# Daily budget: ${agent.dailyTokenBudget ? `${agent.dailyTokenBudget} tokens` : 'no token limit'}, ${agent.dailyCostBudgetUsd ? `$${agent.dailyCostBudgetUsd}` : 'no cost limit'}. Kept in Mission Control and enforced by a later release.`,
    'set -euo pipefail',
    '',
    'MODE="${1:---dry-run}"',
    'case "$MODE" in --dry-run|--apply) ;; *) echo "Usage: bash $0 [--dry-run|--apply]" >&2; exit 2 ;; esac',
    '',
    `SLUG=${slug}`,
    `PROFILE=${profile}`,
    'HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"',
    'BOOTSTRAP="${BOOTSTRAP:-./integrations/hermes/mission-control/bootstrap.sh}"',
    '[ -x "$BOOTSTRAP" ] || { echo "Set BOOTSTRAP to the path of bootstrap.sh" >&2; exit 2; }',
    '',
    'WORK="$(mktemp -d)"',
    'trap \'rm -rf "$WORK"\' EXIT',
    '',
    `# 1. ${sections[0]}`,
    `cat > "$WORK/role.md" <<'${delimiter}'`,
    role.replace(/\n$/, ''),
    delimiter,
    '',
    `# 2. ${sections[1]}`,
    `"$BOOTSTRAP" "$MODE" --prefix mc- --agent "$SLUG" --role-file "$WORK/role.md" --description ${description} --home "$HERMES_HOME"`,
    '',
    `# 3. ${sections[2]}`,
    'PROFILE_ENV="$HERMES_HOME/profiles/$PROFILE/.env"',
    'if [ "$MODE" = "--apply" ]; then',
    '  if [ -f "$PROFILE_ENV" ] && grep -q \'^API_SERVER_KEY=\' "$PROFILE_ENV"; then',
    '    echo "SKIP key: $PROFILE_ENV already has API_SERVER_KEY (left as is)."',
    '  else',
    '    ( umask 077; printf \'API_SERVER_KEY=%s\\n\' "$(openssl rand -hex 32)" >> "$PROFILE_ENV" )',
    '    echo "WROTE API_SERVER_KEY to $PROFILE_ENV (value not shown)."',
    '  fi',
    'else',
    '  echo "Would generate API_SERVER_KEY (openssl rand -hex 32) in $PROFILE_ENV if it is missing."',
    'fi',
    '',
    '# 4-6. The remaining steps are manual. They are printed, not run: this script never edits',
    '#      config.yaml or worker.env, and never reloads or restarts anything.',
    "cat <<'MC_NEXT_STEPS'",
    '',
    'NEXT STEPS (run them yourself)',
    ''
  ]

  lines.push(`${sections[3]}:`)

  if (fragment) {
    lines.push(
      `  Back up first: cp ${profileDir}/config.yaml ${profileDir}/config.yaml.bak-$(date +%F)`,
      `  Put the bearer token in ${profileDir}/.env as MISSION_CONTROL_AGENT_TOOLS_TOKEN (do not print it).`,
      '  Merge this into config.yaml (check the key names against the Hermes docs for your version):',
      '',
      ...fragment.split('\n').map(line => `    ${line}`)
    )
  } else {
    lines.push('  Add nothing: this agent has no tools, so every toolset must stay disabled.')
  }

  lines.push(
    '',
    `${sections[4]}:`,
    '  Append the profile key to the worker environment file without printing it, replacing the path:',
    `    sed -n 's/^API_SERVER_KEY=/${envName(slug)}=/p' ${profileDir}/.env >> /path/to/worker.env`,
    '  Then reload the profile as the Hermes docs describe for that profile. Never run hermes gateway restart.',
    '',
    `${sections[5]}:`,
    '  node integrations/hermes/mission-control/worker.mjs --check --report',
    `  curl -s -H "Authorization: Bearer $(sed -n 's/^API_SERVER_KEY=//p' ${profileDir}/.env)" "$MISSION_CONTROL_HERMES_RUNS_URL/p/${profile}/v1/toolsets"`,
    agent.toolAllowlist.length
      ? `  Expect exactly one enabled MCP toolset (mission_control_tools) listing only: ${agent.toolAllowlist.join(', ')}.`
      : '  Expect every toolset disabled, or no toolsets at all.',
    `  The check must show "passed": true for ${slug}. Then activate it in Mission Control (within 24 hours).`,
    'MC_NEXT_STEPS',
    ''
  )

  const text = lines.join('\n')
  const hash = createHash('sha256').update(text).digest('hex')

  return {
    filename: `provision-${slug}.sh`,
    text,
    hash,
    sections,
    configVersion: agent.configVersion,
    instructionVersion: source.instructionVersion
  }
}
