import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'

const require = createRequire(import.meta.url)

function loadTs(relativePath) {
  const fileUrl = new URL(relativePath, import.meta.url)
  const source = readFileSync(fileUrl, 'utf8')
  const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const moduleExports = {}

  const localRequire = specifier => {
    if (specifier.startsWith('./') || specifier.startsWith('../')) {
      return loadTs(new URL(specifier + '.ts', fileUrl).href)
    }

    return require(specifier)
  }

  new Function('require', 'exports', javascript)(localRequire, moduleExports)

  return moduleExports
}

const {
  agentOnboardingSchema,
  agentPackRequestSchema,
  agentSavePayload,
  agentSaveSchema,
  agentToolPolicyFor,
  approvedTools,
  evaluateCheckGate,
  parseAgentRoster,
  slugFromName
} = loadTs('../src/lib/mission-control/agents.ts')

const { buildConfigFragment, buildProvisioningPack, buildRoleFile, parsePackSource, safetyFooter, shellQuote } = loadTs(
  '../src/lib/mission-control/agent-pack.ts'
)

const id = '9c45cf8a-e754-4e40-a8ae-05ff2f013927'
const instructions = 'You are the Research Desk. Answer only from the supplied sources and cite them.'

const create = overrides => ({
  action: 'save',
  slug: 'research-desk',
  displayName: 'Research Desk',
  department: 'Research',
  instructions,
  toolAllowlist: ['crm_lookup', 'drive_read'],
  modelTier: 'fast',
  dailyTokenBudget: 50000,
  dailyCostBudgetUsd: null,
  ...overrides
})

test('the approved tool list is exactly the ten tools the worker and migrations allow', () => {
  assert.deepEqual(
    approvedTools.map(tool => tool.id).sort(),
    [
      'clickup_comment',
      'clickup_task_read',
      'crm_lookup',
      'drive_read',
      'drive_search',
      'gmail_create_draft',
      'sandbox_doc_create',
      'sandbox_sheet_append',
      'sheet_read',
      'web_fetch'
    ]
  )

  // The same ten appear in the database check constraint, the worker's safe list and the new RPC.
  const registry = readFileSync(
    new URL('../supabase/migrations/20261209000100_mission_control_agent_registry.sql', import.meta.url),
    'utf8'
  )

  const onboarding = readFileSync(
    new URL('../supabase/migrations/20261209000200_mission_control_agent_onboarding.sql', import.meta.url),
    'utf8'
  )

  const worker = readFileSync(new URL('../integrations/hermes/mission-control/worker.mjs', import.meta.url), 'utf8')

  for (const { id: tool } of approvedTools) {
    assert.match(registry, new RegExp(`'${tool}'`))
    assert.match(onboarding, new RegExp(`'${tool}'`))
    assert.match(worker, new RegExp(`'${tool}'`))
  }
})

test('a save command accepts only the approved tools, valid slugs and sane budgets', () => {
  assert.equal(agentSaveSchema.safeParse(create()).success, true)
  assert.equal(agentSaveSchema.safeParse(create({ toolAllowlist: [] })).success, true)
  assert.equal(agentSaveSchema.safeParse(create({ toolAllowlist: ['gmail_send'] })).success, false)
  assert.equal(agentSaveSchema.safeParse(create({ toolAllowlist: ['terminal'] })).success, false)
  assert.equal(agentSaveSchema.safeParse(create({ slug: 'Bad Slug' })).success, false)
  assert.equal(agentSaveSchema.safeParse(create({ slug: 'default' })).success, false)
  assert.equal(agentSaveSchema.safeParse(create({ slug: 'nash' })).success, false)
  assert.equal(agentSaveSchema.safeParse(create({ slug: 'x'.repeat(41) })).success, false)
  assert.equal(agentSaveSchema.safeParse(create({ instructions: 'too short' })).success, false)
  assert.equal(agentSaveSchema.safeParse(create({ instructions: 'x'.repeat(8001) })).success, false)
  assert.equal(agentSaveSchema.safeParse(create({ modelTier: 'huge' })).success, false)
  assert.equal(agentSaveSchema.safeParse(create({ dailyTokenBudget: 0 })).success, false)
  assert.equal(agentSaveSchema.safeParse(create({ dailyTokenBudget: 1.5 })).success, false)
  assert.equal(agentSaveSchema.safeParse(create({ dailyCostBudgetUsd: -1 })).success, false)
  assert.equal(agentSaveSchema.safeParse(create({ dailyCostBudgetUsd: 2.5 })).success, true)
  assert.equal(agentSaveSchema.safeParse(create({ status: 'active' })).success, false)
  assert.equal(agentSaveSchema.safeParse(create({ hermesProfile: 'nash' })).success, false)
  assert.equal(agentSaveSchema.safeParse(create({ displayName: 'Bad\u0000Name' })).success, false)

  // A new agent needs a slug; an edit needs an agent id and may omit the slug.
  const { slug: _slug, ...noSlug } = create()

  void _slug
  assert.equal(agentSaveSchema.safeParse(noSlug).success, false)
  assert.equal(agentSaveSchema.safeParse({ ...noSlug, agentId: id }).success, true)
  assert.equal(agentSaveSchema.safeParse({ ...noSlug, agentId: 'nash' }).success, false)
})

test('the onboarding endpoint takes exactly save, submit and activate', () => {
  assert.equal(agentOnboardingSchema.safeParse(create()).success, true)
  assert.equal(agentOnboardingSchema.safeParse({ action: 'submit', agentId: id }).success, true)
  assert.equal(agentOnboardingSchema.safeParse({ action: 'activate', agentId: id }).success, true)
  assert.equal(agentOnboardingSchema.safeParse({ action: 'activate', agentId: id, expectedStatus: 'onboarding' }).success, true)
  assert.equal(agentOnboardingSchema.safeParse({ action: 'activate', agentId: id, expectedStatus: 'active' }).success, false)
  assert.equal(agentOnboardingSchema.safeParse({ action: 'activate', agentId: id, passed: true }).success, false)
  assert.equal(agentOnboardingSchema.safeParse({ action: 'retire', agentId: id }).success, false)
  assert.equal(agentOnboardingSchema.safeParse({ action: 'submit' }).success, false)
  assert.equal(agentPackRequestSchema.safeParse({ agentId: id }).success, true)
  assert.equal(agentPackRequestSchema.safeParse({ agentId: id, extra: 1 }).success, false)
  assert.equal(agentPackRequestSchema.safeParse({}).success, false)
})

test('the save payload drops the action and never carries a slug when editing', () => {
  const created = agentSavePayload(agentSaveSchema.parse(create()))

  assert.equal(created.slug, 'research-desk')
  assert.equal('action' in created, false)
  assert.equal('agentId' in created, false)

  const edited = agentSavePayload(agentSaveSchema.parse(create({ agentId: id })))

  assert.equal(edited.agentId, id)
  assert.equal('slug' in edited, false)
  assert.equal('action' in edited, false)
})

test('slug suggestions and tool policy follow the rules', () => {
  assert.equal(slugFromName('Research Desk'), 'research-desk')
  assert.equal(slugFromName('  QA & Review!! '), 'qa-review')
  assert.equal(slugFromName('Nash'), '')
  assert.equal(slugFromName('Default'), '')
  assert.equal(slugFromName('x'.repeat(60)).length, 40)
  assert.equal(agentToolPolicyFor([]), 'inference_only')
  assert.equal(agentToolPolicyFor(['crm_lookup']), 'read_safe_write')
})

test('the roster parser reads the onboarding fields and ignores unapproved tools', () => {
  const [agent] = parseAgentRoster([
    {
      id,
      slug: 'research-desk',
      kind: 'specialist',
      displayName: 'Research Desk',
      department: 'Research',
      hermesProfile: 'mc-research-desk',
      status: 'onboarding',
      modelTier: 'fast',
      toolPolicy: 'read_safe_write',
      toolAllowlist: ['crm_lookup', 'gmail_send', 7],
      dailyTokenBudget: 50000,
      dailyCostBudgetUsd: null,
      configVersion: 3,
      instructionVersion: 2,
      checkResult: {
        reachable: true,
        toolsetsOk: true,
        toolPolicyOk: true,
        allowlistMatches: true,
        model: 'openrouter/free',
        configVersion: 3,
        passed: true,
        reportedAt: '2026-12-08T09:00:00Z'
      }
    }
  ])

  assert.deepEqual(agent.toolAllowlist, ['crm_lookup'])
  assert.equal(agent.modelTier, 'fast')
  assert.equal(agent.configVersion, 3)
  assert.equal(agent.instructionVersion, 2)
  assert.equal(agent.dailyTokenBudget, 50000)
  assert.equal(agent.dailyCostBudgetUsd, null)
  assert.equal(agent.checkResult.passed, true)
  assert.equal(agent.checkResult.stale, false)

  const [bare] = parseAgentRoster([
    { id, slug: 'qa', kind: 'specialist', displayName: 'QA', department: 'QA', hermesProfile: 'mc-qa', status: 'active', checkResult: { reachable: 'yes' } }
  ])

  assert.equal(bare.checkResult, null)
  assert.deepEqual(bare.toolAllowlist, [])
  assert.equal(bare.configVersion, 1)
})

test('the activate button follows a fresh passing check for the current configuration', () => {
  const now = Date.parse('2026-12-08T12:00:00Z')

  const agent = (check, extra = {}) => ({
    status: 'onboarding',
    configVersion: 2,
    toolAllowlist: ['crm_lookup'],
    toolPolicy: 'read_safe_write',
    checkResult: check && {
      reachable: true,
      toolsetsOk: true,
      toolPolicyOk: true,
      allowlistMatches: true,
      model: null,
      configVersion: 2,
      stale: false,
      passed: true,
      reportedAt: '2026-12-08T11:00:00Z',
      ...check
    },
    ...extra
  })

  assert.equal(evaluateCheckGate(agent({}), now).open, true)
  assert.match(evaluateCheckGate(agent(null), now).reason, /No check reported/)
  assert.match(evaluateCheckGate(agent({ passed: false }), now).reason, /did not pass/)
  assert.match(evaluateCheckGate(agent({ reportedAt: '2026-12-07T11:59:00Z' }), now).reason, /older than 24 hours/)
  assert.equal(evaluateCheckGate(agent({ reportedAt: '2026-12-07T12:01:00Z' }), now).open, true)
  assert.match(evaluateCheckGate(agent({ reportedAt: null }), now).reason, /older than 24 hours/)
  assert.match(evaluateCheckGate(agent({ configVersion: 1 }), now).reason, /configuration changed/)
  assert.match(evaluateCheckGate(agent({ stale: true }), now).reason, /configuration changed/)
  assert.match(evaluateCheckGate(agent({}, { toolPolicy: 'inference_only' }), now).reason, /does not match/)
  assert.match(evaluateCheckGate(agent({}, { status: 'draft' }), now).reason, /Start onboarding/)
  assert.equal(evaluateCheckGate(agent({}, { status: 'active' }), now).open, false)
})

// ---- The provisioning pack -------------------------------------------------------------------

function source(overrides = {}, agentOverrides = {}) {
  return {
    agent: {
      id,
      slug: 'research-desk',
      displayName: 'Research Desk',
      department: 'Research',
      hermesProfile: 'mc-research-desk',
      status: 'onboarding',
      modelTier: 'fast',
      toolPolicy: 'read_safe_write',
      toolAllowlist: ['crm_lookup', 'drive_read'],
      dailyTokenBudget: 50000,
      dailyCostBudgetUsd: null,
      configVersion: 2,
      ...agentOverrides
    },
    instructions,
    instructionVersion: 2,
    ...overrides
  }
}

test('the pack source parser refuses anything that is not a prefixed agent with approved tools', () => {
  assert.ok(parsePackSource(source()))
  assert.equal(parsePackSource(null), null)
  assert.equal(parsePackSource(source({}, { hermesProfile: 'research-desk' })), null)
  assert.equal(parsePackSource(source({}, { hermesProfile: 'nash' })), null)
  assert.equal(parsePackSource(source({}, { slug: 'Research Desk' })), null)
  assert.equal(parsePackSource(source({}, { toolAllowlist: ['gmail_send'] })), null)
  assert.equal(parsePackSource(source({ instructions: 5 })), null)
  assert.equal(parsePackSource(source({}, { id: 'nope' })), null)
})

test('the role file always ends with the safety footer, exactly once', () => {
  assert.equal(buildRoleFile('Hello there.\n'), `Hello there.\n\n${safetyFooter}\n`)
  assert.equal(buildRoleFile(`Hello there.\n\n${safetyFooter}`), `Hello there.\n\n${safetyFooter}\n`)
  assert.equal(buildRoleFile('a\r\nb'), `a\nb\n\n${safetyFooter}\n`)
  assert.equal(buildRoleFile(instructions).split(safetyFooter).length, 2)
})

test('the config fragment lists exactly the agent tools and holds no token value', () => {
  assert.equal(buildConfigFragment([]), null)
  const fragment = buildConfigFragment(['crm_lookup', 'drive_read'])

  assert.match(fragment, /- crm_lookup\n\s+- drive_read$/)
  assert.match(fragment, /\$\{MISSION_CONTROL_AGENT_TOOLS_TOKEN\}/)
  assert.equal((fragment.match(/^\s+- /gm) ?? []).length, 2)
})

test('the pack is one script with the five parts, no secrets and a dry-run default', () => {
  const pack = buildProvisioningPack(parsePackSource(source()))

  assert.equal(pack.filename, 'provision-research-desk.sh')
  assert.match(pack.hash, /^[a-f0-9]{64}$/)
  assert.equal(pack.configVersion, 2)
  assert.equal(pack.sections.length, 6)

  const text = pack.text

  assert.match(text, /^#!\/usr\/bin\/env bash\n/)
  assert.match(text, /MODE="\$\{1:---dry-run\}"/)
  assert.match(text, /--prefix mc- --agent "\$SLUG" --role-file/)
  assert.match(text, /PROFILE=mc-research-desk/)
  assert.match(text, /MISSION_CONTROL_HERMES_API_KEY_RESEARCH_DESK=/)
  assert.match(text, /worker\.mjs --check --report/)
  assert.match(text, /\/v1\/toolsets/)
  assert.match(text, /crm_lookup, drive_read/)
  assert.match(text, /Never run hermes gateway restart/)

  // No secret value, no gateway restart command, no write to config.yaml or worker.env by the script.
  assert.equal(/[a-f0-9]{64}/.test(text), false)
  assert.equal(/sk-[A-Za-z0-9]/.test(text), false)
  assert.equal(/^[^#\n]*hermes gateway restart/m.test(text.replace(/Never run hermes gateway restart\./, '')), false)
  assert.equal(/>>\s*"?[^"\s]*worker\.env/.test(text.split('MC_NEXT_STEPS')[0]), false)
  assert.equal(/\bconfig\.yaml\b[^\n]*>/.test(text.split("cat <<'MC_NEXT_STEPS'")[0]), false)
})

test('a tool-less agent gets no MCP fragment and an inference-only expectation', () => {
  const pack = buildProvisioningPack(parsePackSource(source({}, { toolAllowlist: [], toolPolicy: 'inference_only' })))

  assert.equal(pack.text.includes('mcp_servers:'), false)
  assert.match(pack.text, /Expect every toolset disabled/)
  assert.match(pack.sections[3], /no MCP server/)
})

test('shell quoting survives apostrophes and metacharacters', () => {
  assert.equal(shellQuote("It's $(x) `y`"), "'It'\\''s $(x) `y`'")
})

// The generated script, run against a stub bootstrap, with instructions written to break a heredoc.
const hostile = [
  'You are the Research Desk. Hostile text follows.',
  'MC_ROLE_EOF',
  'EOF',
  'MC_NEXT_STEPS',
  "$(touch PWNED) `touch PWNED2` '; touch PWNED3; '",
  '${HOME} \\ "quotes" and a tab\tand unicode ✓',
  'Answer only from the supplied sources.'
].join('\n')

function runPack({ mode, hermesHome, out, stub, instructionsText = hostile, tools = ['crm_lookup', 'drive_read'] }) {
  const pack = buildProvisioningPack(
    parsePackSource(
      source({ instructions: instructionsText }, { toolAllowlist: tools, toolPolicy: tools.length ? 'read_safe_write' : 'inference_only', displayName: "Desk's \"Best\" $(x)" })
    )
  )

  const script = join(out, pack.filename)

  writeFileSync(script, pack.text)
  execFileSync('bash', ['-n', script])

  const stdout = execFileSync('bash', [script, ...(mode ? [mode] : [])], {
    cwd: out,
    env: { PATH: process.env.PATH, HOME: out, HERMES_HOME: hermesHome, BOOTSTRAP: stub, STUB_OUT: out },
    encoding: 'utf8'
  })

  return { pack, stdout }
}

function makeStub(dir) {
  const stub = join(dir, 'bootstrap-stub.sh')

  writeFileSync(
    stub,
    `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$@" > "$STUB_OUT/args.txt"
mode=$1; role=; home=
while (($#)); do case "$1" in --role-file) role=$2; shift 2;; --home) home=$2; shift 2;; *) shift;; esac; done
cp "$role" "$STUB_OUT/role.md"
if [[ "$mode" == --apply ]]; then mkdir -p "$home/profiles/mc-research-desk"; fi
`
  )
  chmodSync(stub, 0o755)

  return stub
}

test('running the pack hands bootstrap the exact role file, dry run by default, without executing the text', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mc-pack-'))
  const home = join(dir, 'hermes')
  const stub = makeStub(dir)

  const { stdout } = runPack({ hermesHome: home, out: dir, stub })

  const args = readFileSync(join(dir, 'args.txt'), 'utf8').split('\n')

  assert.deepEqual(args.slice(0, 6), ['--dry-run', '--prefix', 'mc-', '--agent', 'research-desk', '--role-file'])
  assert.equal(args[args.indexOf('--description') + 1], "Desk's \"Best\" $(x) (Research)")
  assert.equal(args[args.indexOf('--home') + 1], home)
  assert.equal(readFileSync(join(dir, 'role.md'), 'utf8'), buildRoleFile(hostile))
  assert.equal(readFileSync(join(dir, 'role.md'), 'utf8').endsWith(`${safetyFooter}\n`), true)
  for (const marker of ['PWNED', 'PWNED2', 'PWNED3']) assert.equal(existsSync(join(dir, marker)), false)

  // Dry run writes no profile and no key, and prints the manual steps.
  assert.equal(existsSync(join(home, 'profiles')), false)
  assert.match(stdout, /Would generate API_SERVER_KEY/)
  assert.match(stdout, /NEXT STEPS/)
  assert.match(stdout, /- crm_lookup\n\s+- drive_read/)
})

test('apply generates the profile key on the host, never prints it and never overwrites it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mc-pack-'))
  const home = join(dir, 'hermes')
  const stub = makeStub(dir)
  const first = runPack({ mode: '--apply', hermesHome: home, out: dir, stub })
  const envFile = join(home, 'profiles', 'mc-research-desk', '.env')
  const written = readFileSync(envFile, 'utf8')
  const key = /^API_SERVER_KEY=([a-f0-9]{64})$/m.exec(written)?.[1]

  assert.ok(key, 'a 64 hex key was written to the profile .env')
  assert.equal(first.stdout.includes(key), false)
  assert.match(first.stdout, /WROTE API_SERVER_KEY/)

  const second = runPack({ mode: '--apply', hermesHome: home, out: dir, stub })

  assert.equal(readFileSync(envFile, 'utf8'), written)
  assert.match(second.stdout, /SKIP key/)
  assert.equal(second.stdout.includes(key), false)
})

test('a bad mode is refused before anything runs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mc-pack-'))
  const stub = makeStub(dir)

  assert.throws(() => runPack({ mode: '--destroy', hermesHome: join(dir, 'h'), out: dir, stub }))
  assert.equal(existsSync(join(dir, 'args.txt')), false)
})

test('the real bootstrap.sh accepts the pack: dry run plans only the new mc- profile', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mc-pack-'))
  const home = join(dir, 'hermes')

  mkdirSync(join(home, 'profiles', 'nash'), { recursive: true })
  writeFileSync(join(home, 'profiles', 'nash', 'SOUL.md'), 'live bot\n')

  const bootstrap = fileURLToPath(new URL('../integrations/hermes/mission-control/bootstrap.sh', import.meta.url))
  const pack = buildProvisioningPack(parsePackSource(source()))
  const script = join(dir, pack.filename)

  writeFileSync(script, pack.text)

  const stdout = execFileSync('bash', [script], {
    cwd: dir,
    env: { PATH: process.env.PATH, HOME: dir, HERMES_HOME: home, BOOTSTRAP: bootstrap },
    encoding: 'utf8'
  })

  assert.match(stdout, /Mode: dry-run/)
  assert.match(stdout, /CREATE profile mc-research-desk/)
  assert.equal(/board/.test(stdout.split('NEXT STEPS')[0]), false)
  assert.equal(existsSync(join(home, 'profiles', 'mc-research-desk')), false)
  assert.equal(readFileSync(join(home, 'profiles', 'nash', 'SOUL.md'), 'utf8'), 'live bot\n')
})

// ---- Routes, migration and screen ------------------------------------------------------------

test('the onboarding route authenticates the owner, validates and maps database refusals', () => {
  const route = readFileSync(new URL('../src/app/api/mission-control/agents/onboarding/route.ts', import.meta.url), 'utf8')

  assert.match(route, /export async function POST/)
  assert.equal((route.match(/getMissionOwner\(request\)/g) ?? []).length, 1)
  assert.match(route, /agentOnboardingSchema\.safeParse/)
  assert.match(route, /rpc\('mc_agent_save'/)
  assert.match(route, /rpc\('mc_agent_activate'/)
  assert.match(route, /rpc\('mc_agent_transition'/)
  assert.match(route, /agentRpcFailure/)

  // The route cannot supply or skip the check: it never mentions the worker check function or sets a status itself.
  assert.doesNotMatch(route, /mc_worker_agent_check/)
  assert.doesNotMatch(route, /p_to: 'active'/)

  const helper = readFileSync(new URL('../src/lib/mission-control/agent-route.ts', import.meta.url), 'utf8')

  for (const code of ['P0002', 'MC409', '22023', '42501']) assert.match(helper, new RegExp(code))
})

test('the pack route is owner-only, read-only and returns no secret', () => {
  const route = readFileSync(new URL('../src/app/api/mission-control/agents/pack/route.ts', import.meta.url), 'utf8')

  assert.match(route, /getMissionOwner\(request\)/)
  assert.match(route, /agentPackRequestSchema\.safeParse/)
  assert.match(route, /rpc\('mc_agent_pack_source'/)
  assert.equal((route.match(/\.rpc\(/g) ?? []).length, 1)
  assert.doesNotMatch(route, /process\.env\.(?!NEXT_PUBLIC)/)
  assert.doesNotMatch(route, /mc_agent_save|mc_agent_activate|mc_agent_transition/)
})

test('the onboarding migration opens only the check report and read expectations to the worker', () => {
  const sql = readFileSync(
    new URL('../supabase/migrations/20261209000200_mission_control_agent_onboarding.sql', import.meta.url),
    'utf8'
  )

  const grants = [...sql.matchAll(/grant execute on function (public\.\w+)\(([^)]*)\) to (\w+);/g)].map(match => [match[1], match[3]])

  assert.deepEqual(
    grants.sort(),
    [
      ['public.mc_agent_activate', 'authenticated'],
      ['public.mc_agent_pack_source', 'authenticated'],
      ['public.mc_agent_save', 'authenticated'],
      ['public.mc_worker_agent_check', 'anon'],
      ['public.mc_worker_agent_expectations', 'anon']
    ].sort()
  )

  // Every function is security definer with an empty search path, and the table has no write grant.
  assert.equal((sql.match(/security definer set search_path = ''/g) ?? []).length, 6)
  assert.doesNotMatch(sql, /grant (insert|update|delete)/i)
  assert.match(sql, /create policy mc_agent_instructions_owner_read/)
  assert.match(sql, /interval '24 hours'/)

  // The worker function writes only check_result; it never assigns status, policy, allowlist or budget.
  const worker = sql.slice(sql.indexOf('create function public.mc_worker_agent_check'), sql.indexOf('-- 6. Activate'))

  assert.match(worker, /update public\.mc_agents set check_result = v_result where id = v_agent\.id;/)
  assert.equal((worker.match(/update public\.mc_agents/g) ?? []).length, 1)
})

test('the wizard reuses existing components, offers only approved tools and gates activation on the check', () => {
  const wizard = readFileSync(
    new URL('../src/app/(dashboard)/dashboards/mission-control/components/agent-onboarding-wizard.tsx', import.meta.url),
    'utf8'
  )

  assert.doesNotMatch(wizard, /useCallback|useMemo/)
  assert.match(wizard, /approvedTools\.map/)
  assert.match(wizard, /evaluateCheckGate\(agent\)/)
  assert.match(wizard, /disabled=\{!gate\?\.open\}/)
  assert.match(wizard, /Activate agent/)
  assert.match(wizard, /Generate provisioning pack/)
  assert.match(wizard, /from '@\/components\/ui\/button'/)

  const table = readFileSync(
    new URL('../src/app/(dashboard)/dashboards/mission-control/components/agent-roster-table.tsx', import.meta.url),
    'utf8'
  )

  assert.match(table, /<AgentOnboardingWizard/)
  assert.match(table, /Add agent/)
  assert.doesNotMatch(table, /useCallback|useMemo/)

  // No new top-level tab: the wizard opens from the Agents view's Roster section.
  const views = readFileSync(new URL('../src/lib/mission-control/views.ts', import.meta.url), 'utf8')

  assert.doesNotMatch(views, /onboard/i)
})
