'use client'

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'

import {
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  GitBranch,
  Layers,
  Play,
  Rocket,
  Sparkles,
  Terminal,
  Trash2
} from 'lucide-react'

import {
  missionAssignees,
  type MissionAssignment,
  type MissionPriority,
  type MissionTemplate
} from '@/lib/mission-control/missions'
import type { View } from '@/lib/mission-control/views'
import { getSupabase } from '@/lib/supabase'

import { useMissionControl } from '../mission-control-context'
import { MissionDag } from '../mission-dag'

type ConsoleTab = 'console' | 'deploy' | 'studio'

const PROMPT_TEMPLATES: {
  id: string
  title: string
  modelLabel: string
  template: string
  defaults: Record<string, string>
}[] = [
  {
    id: 'support-reply',
    title: 'Support reply',
    modelLabel: 'OpenRouter Free',
    template:
      'Write a short reply to {customer} at {company} about {issue}. Keep it under 70 words and sign it from {agent}.',
    defaults: {
      customer: 'Hannah Brooks',
      company: 'Northwind Dental',
      issue: 'a double charge on Nov 1',
      agent: 'Nash at Ramon AI'
    }
  },
  {
    id: 'kickoff-note',
    title: 'Kickoff note',
    modelLabel: 'OpenRouter Free',
    template:
      'Summarize the kickoff milestones for {client} covering {scope} with target launch on {date} from {agent}.',
    defaults: {
      client: 'Acme Logistics',
      scope: 'n8n billing & CRM sync',
      date: 'Friday',
      agent: 'Delivery Ops'
    }
  },
  {
    id: 'outbound-intro',
    title: 'Outbound intro',
    modelLabel: 'OpenRouter Free',
    template:
      'Draft a crisp 3-sentence intro email to {prospect} at {company} highlighting {pain} solved by {agent}.',
    defaults: {
      prospect: 'Jordan Lee',
      company: 'Peak Freight',
      pain: 'manual invoice reconciliation',
      agent: 'Sales Ops'
    }
  }
]

export type SwarmTopology = 'hierarchical' | 'pipeline' | 'star' | 'mesh'
export type ConsoleTemplate =
  | MissionTemplate
  | 'outbound_prospecting'
  | 'pre_call_brief'
  | 'post_call_proposal'
  | 'support_triage'

type ConsoleStats = {
  activeMissions: number
  awaitingReview: number
  blocked: number
  pendingApprovals: number
}

type ConsoleApiResponse = {
  reply?: string
  missionId?: string
  template?: string
  stats?: ConsoleStats
  snapshot?: unknown
  error?: string
  message?: string
}

type TranscriptEntry = {
  id: string
  kind: 'system' | 'user' | 'launch' | 'reply' | 'error'
  target: string
  text: string
  missionId?: string
  template?: string
  stats?: ConsoleStats
  snapshot?: unknown
  timestamp: string
}

const SLASH_COMMANDS: { cmd: string; kind: 'query' | 'directive'; template?: ConsoleTemplate; label: string; sample: string }[] = [
  { cmd: '/status', kind: 'query', label: 'Live status', sample: '' },
  { cmd: '/blockers', kind: 'query', label: 'Blocked steps', sample: '' },
  { cmd: '/approvals', kind: 'query', label: 'Pending approvals', sample: '' },
  { cmd: '/brief', kind: 'directive', template: 'founder_brief', label: 'Founder brief', sample: 'Daily executive brief' },
  { cmd: '/kickoff', kind: 'directive', template: 'client_kickoff', label: 'Client kickoff', sample: 'Kickoff for Acme Corp' },
  { cmd: '/lead', kind: 'directive', template: 'lead_review', label: 'Lead review', sample: 'Qualify inbound enterprise lead' },
  { cmd: '/outbound', kind: 'directive', template: 'outbound_prospecting', label: 'Outbound prospecting', sample: 'Build target account list and outreach' },
  { cmd: '/precall', kind: 'directive', template: 'pre_call_brief', label: 'Pre-call brief', sample: 'Prepare discovery call dossier' },
  { cmd: '/proposal', kind: 'directive', template: 'post_call_proposal', label: 'Post-call proposal', sample: 'Draft SOW & proposal from call notes' },
  { cmd: '/billing', kind: 'directive', template: 'milestone_billing', label: 'Milestone billing', sample: 'Review Q4 milestone billing' },
  { cmd: '/support', kind: 'directive', template: 'support_triage', label: 'Support triage', sample: 'Triage urgent client support ticket' },
  { cmd: '/campaign', kind: 'directive', template: 'content_campaign', label: 'Content campaign', sample: 'LinkedIn case study campaign' },
  { cmd: '/audit', kind: 'directive', template: 'ops_audit', label: 'Ops audit', sample: 'Weekly SOP & SLA audit' },
  { cmd: '/recovery', kind: 'directive', template: 'automation_recovery', label: 'Automation recovery', sample: 'Investigate failed workflow run' }
]

const SWARM_TEMPLATES: {
  id: ConsoleTemplate
  title: string
  subtitle: string
  topology: SwarmTopology
  defaultTeam: string[]
  defaultCapabilities: string[]
  defaultObjective: string
  defaultDone: string
  priority: MissionPriority
}[] = [
  {
    id: 'client_kickoff',
    title: 'Client Kickoff',
    subtitle: 'Align Delivery, Client Success, and Ops for a new engagement.',
    topology: 'hierarchical',
    defaultTeam: ['nash', 'delivery-client-ops', 'client-success'],
    defaultCapabilities: ['Knowledge Library', 'ClickUp Sync', 'Slack Brief'],
    defaultObjective: 'Launch structured client onboarding, workspace setup, and kickoff brief.',
    defaultDone: 'Kickoff deck, task board, and welcome brief approved by owner.',
    priority: 'high'
  },
  {
    id: 'founder_brief',
    title: 'Founder Brief',
    subtitle: 'Executive synthesis across revenue, delivery risks, and approvals.',
    topology: 'star',
    defaultTeam: ['nash', 'miku', 'sales-revenue-ops', 'finance-back-office'],
    defaultCapabilities: ['Telemetry Read', 'Knowledge Library', 'Email Draft'],
    defaultObjective: 'Compile today’s executive summary with key blockers, cashflow, and pipeline.',
    defaultDone: 'Concise founder brief published to Content Library.',
    priority: 'normal'
  },
  {
    id: 'lead_review',
    title: 'Lead Review',
    subtitle: 'Qualify inbound prospects, enrich context, and draft follow-ups.',
    topology: 'pipeline',
    defaultTeam: ['sales-revenue-ops', 'marketing', 'nash'],
    defaultCapabilities: ['CRM Update', 'Email Draft', 'Knowledge Library'],
    defaultObjective: 'Score inbound lead fit, map pain points, and prepare discovery agenda.',
    defaultDone: 'Qualified lead brief and personalized outreach draft ready for review.',
    priority: 'high'
  },
  {
    id: 'content_campaign',
    title: 'Content Campaign',
    subtitle: 'Research, draft, QA, and stage multi-channel marketing assets.',
    topology: 'pipeline',
    defaultTeam: ['marketing', 'qa', 'miku'],
    defaultCapabilities: ['Knowledge Library', 'Drive Artifact', 'Slack Brief'],
    defaultObjective: 'Produce multi-format campaign assets anchored on recent client wins.',
    defaultDone: 'Copy, visual brief, and QA sign-off saved in Agent Output Library.',
    priority: 'normal'
  },
  {
    id: 'ops_audit',
    title: 'Ops Audit',
    subtitle: 'Inspect SOP compliance, automation health, and SLA bottlenecks.',
    topology: 'mesh',
    defaultTeam: ['operations', 'engineering-data', 'qa'],
    defaultCapabilities: ['Telemetry Read', 'Audit Trail', 'Knowledge Library'],
    defaultObjective: 'Audit active automations, error rates, and SOP adherence across departments.',
    defaultDone: 'Audit report with prioritized remediation tasks logged.',
    priority: 'normal'
  },
  {
    id: 'outbound_prospecting',
    title: 'Outbound Prospecting',
    subtitle: 'Research ICP accounts, enrich contacts, and stage personalized outreach.',
    topology: 'pipeline',
    defaultTeam: ['marketing', 'sales-revenue-ops', 'nash'],
    defaultCapabilities: ['CRM Update', 'Email Draft', 'Knowledge Library'],
    defaultObjective: 'Identify ICP target accounts, verify decision-makers, and stage outbound email sequences.',
    defaultDone: 'CRM records updated and outbound Gmail drafts staged for approval.',
    priority: 'high'
  },
  {
    id: 'pre_call_brief',
    title: 'Pre-Call Brief',
    subtitle: 'Compile prospect intel, account history, and discovery talking points.',
    topology: 'star',
    defaultTeam: ['sales-revenue-ops', 'marketing', 'delivery-client-ops'],
    defaultCapabilities: ['Knowledge Library', 'CRM Update', 'Slack Brief'],
    defaultObjective: 'Prepare an executive pre-call intelligence dossier ahead of the discovery call.',
    defaultDone: 'Pre-call dossier and Slack executive brief published before call start.',
    priority: 'high'
  },
  {
    id: 'post_call_proposal',
    title: 'Post-Call Proposal',
    subtitle: 'Turn discovery notes into scoped SOW, pricing, and client proposal drafts.',
    topology: 'hierarchical',
    defaultTeam: ['nash', 'sales-revenue-ops', 'delivery-client-ops', 'finance-back-office'],
    defaultCapabilities: ['Drive Artifact', 'Email Draft', 'CRM Update'],
    defaultObjective: 'Synthesize discovery call notes into a scoped proposal, milestones, and commercial terms.',
    defaultDone: 'Proposal Drive artifact, CRM stage update, and follow-up email staged for review.',
    priority: 'high'
  },
  {
    id: 'support_triage',
    title: 'Support Triage',
    subtitle: 'Diagnose client tickets, trace root cause, and stage response or escalation.',
    topology: 'mesh',
    defaultTeam: ['client-success', 'engineering-data', 'qa'],
    defaultCapabilities: ['Telemetry Read', 'Slack Brief', 'Email Draft'],
    defaultObjective: 'Triage incoming support ticket, verify logs/repro, and prepare client remediation.',
    defaultDone: 'Root cause documented and client response or escalation alert staged.',
    priority: 'urgent'
  }
]

const TOPOLOGIES: { id: SwarmTopology; name: string; desc: string }[] = [
  { id: 'hierarchical', name: 'Hierarchical', desc: 'Nash coordinates department leads and Miku synthesizes outputs.' },
  { id: 'pipeline', name: 'Sequential Pipeline', desc: 'Staged linear handoffs followed by Miku final synthesis.' },
  { id: 'star', name: 'Hub & Spoke', desc: 'Parallel department sweeps aggregated by Miku into one brief.' },
  { id: 'mesh', name: 'Collaborative Mesh', desc: 'Parallel team work cross-checked by QA and consolidated by Nash.' }
]

const CAPABILITIES = [
  'Knowledge Library',
  'Telemetry Read',
  'Audit Trail',
  'ClickUp Sync',
  'Slack Brief',
  'Email Draft',
  'CRM Update',
  'Drive Artifact'
]

const WIZARD_STEPS = [
  { step: 1, label: 'Objective' },
  { step: 2, label: 'Topology' },
  { step: 3, label: 'Team' },
  { step: 4, label: 'Capabilities' },
  { step: 5, label: 'Review & Deploy' }
]

function nowLabel() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function getDeptName(id: string): string {
  return missionAssignees.find(a => a.id === id)?.department ?? id
}

export function buildSwarmDagPreview(
  topology: SwarmTopology,
  rawTeam: string[],
  swarmTitle: string
): MissionAssignment[] {
  const team = rawTeam.filter(Boolean).slice(0, 8)
  const label = swarmTitle.trim() || 'Swarm'

  if (!team.length) return []

  const makeNode = (
    id: string,
    key: string,
    assignee: string,
    title: string,
    dependsOn: string[],
    handoffTo: string[] = []
  ): MissionAssignment => ({
    id,
    key,
    department: getDeptName(assignee),
    assignee,
    title,
    instructions: `${title} for ${label}`,
    executionMode: 'worker',
    status: dependsOn.length === 0 ? 'ready' : 'waiting',
    version: 1,
    dependsOn,
    dueAt: null,
    artifact: null,
    handoffTo
  })

  if (topology === 'pipeline') {
    const nodes: MissionAssignment[] = []

    team.forEach((member, idx) => {
      const id = `preview-pipe-${idx + 1}`
      const prevId = idx > 0 ? [`preview-pipe-${idx}`] : []
      const nextId = idx < team.length - 1 ? [`preview-pipe-${idx + 2}`] : ['preview-pipe-synthesis']

      nodes.push(makeNode(id, `swarm_step_${idx + 1}`, member, `${getDeptName(member)} Pass`, prevId, nextId))
    })

    const lastTeamId = nodes[nodes.length - 1]?.id

    nodes.push(
      makeNode(
        'preview-pipe-synthesis',
        'swarm_synthesis',
        'miku',
        'Executive Synthesis',
        lastTeamId ? [lastTeamId] : []
      )
    )

    return nodes
  }

  if (topology === 'star') {
    const parallelNodes = team.map((member, idx) =>
      makeNode(
        `preview-star-${idx + 1}`,
        `swarm_spoke_${idx + 1}`,
        member,
        `${getDeptName(member)} Workstream`,
        [],
        ['preview-star-synthesis']
      )
    )

    const synthesis = makeNode(
      'preview-star-synthesis',
      'swarm_synthesis',
      'miku',
      'Hub Synthesis',
      parallelNodes.map(n => n.id)
    )

    return [...parallelNodes, synthesis]
  }

  if (topology === 'hierarchical') {
    const nonNash = team.filter(member => member !== 'nash')
    const workerIds = nonNash.map((_, idx) => `preview-hier-worker-${idx + 1}`)

    const rootNode = makeNode(
      'preview-hier-plan',
      'swarm_plan',
      'nash',
      'Coordination & Routing Plan',
      [],
      workerIds.length ? workerIds : ['preview-hier-synthesis']
    )

    const workerNodes = nonNash.map((member, idx) =>
      makeNode(
        `preview-hier-worker-${idx + 1}`,
        `swarm_exec_${idx + 1}`,
        member,
        `${getDeptName(member)} Execution`,
        [rootNode.id],
        ['preview-hier-synthesis']
      )
    )

    const synthesis = makeNode(
      'preview-hier-synthesis',
      'swarm_synthesis',
      'miku',
      'Executive Synthesis',
      workerNodes.length ? workerNodes.map(n => n.id) : [rootNode.id]
    )

    return [rootNode, ...workerNodes, synthesis]
  }

  // mesh: parallel team steps -> qa cross-check -> nash consolidation
  const parallelNodes = team.map((member, idx) =>
    makeNode(
      `preview-mesh-${idx + 1}`,
      `swarm_mesh_${idx + 1}`,
      member,
      `${getDeptName(member)} Analysis`,
      [],
      ['preview-mesh-qa']
    )
  )

  const qaNode = makeNode(
    'preview-mesh-qa',
    'swarm_qa_crosscheck',
    'qa',
    'QA Cross-Check',
    parallelNodes.map(n => n.id),
    ['preview-mesh-consolidation']
  )

  const consolidationNode = makeNode(
    'preview-mesh-consolidation',
    'swarm_consolidation',
    'nash',
    'Nash Consolidation',
    [qaNode.id]
  )

  return [...parallelNodes, qaNode, consolidationNode]
}

function extractSnapshotPreview(snapshot: unknown): {
  items: { id?: string; title: string; detail?: string }[]
} {
  if (!snapshot || typeof snapshot !== 'object') return { items: [] }
  const record = snapshot as Record<string, unknown>
  const items: { id?: string; title: string; detail?: string }[] = []

  const pushArray = (arr: unknown, label: string) => {
    if (!Array.isArray(arr)) return

    for (const raw of arr.slice(0, 4)) {
      if (!raw || typeof raw !== 'object') continue
      const entry = raw as Record<string, unknown>
      const id = typeof entry.missionId === 'string' ? entry.missionId : typeof entry.id === 'string' ? entry.id : undefined

      const title =
        (typeof entry.title === 'string' && entry.title) ||
        (typeof entry.name === 'string' && entry.name) ||
        (typeof entry.key === 'string' && entry.key) ||
        label

      const status = typeof entry.status === 'string' ? entry.status.replaceAll('_', ' ') : ''
      const dept = typeof entry.department === 'string' ? entry.department : ''
      const detail = [label, dept, status].filter(Boolean).join(' · ')

      items.push({ id, title, detail: detail || undefined })
    }
  }

  pushArray(record.missions, 'Mission')
  pushArray(record.blocked, 'Blocked')
  pushArray(record.blockers, 'Blocker')
  pushArray(record.approvals, 'Approval')
  pushArray(record.pendingApprovals, 'Approval')
  pushArray(record.items, 'Item')

  return { items: items.slice(0, 5) }
}

export function ConsoleView({ onNavigate }: { onNavigate: (v: View) => void }) {
  const { missionsData, busy, submitMissionCommand, selectMission, refreshAll } = useMissionControl()
  const [tab, setTab] = useState<ConsoleTab>('console')

  // AI Console state
  const [target, setTarget] = useState<string>('all')
  const [commandInput, setCommandInput] = useState('')
  const [consoleBusy, setConsoleBusy] = useState(false)

  const [transcript, setTranscript] = useState<TranscriptEntry[]>([
    {
      id: 'init-1',
      kind: 'system',
      target: 'ruOS',
      text: 'AgentOS Console ready. Use /status, /blockers, /approvals for live queries, or /brief, /kickoff, /lead, /outbound, /precall, /proposal, /billing, /support, /campaign, /audit, /recovery, @agent mentions, or any plain-English objective.',
      timestamp: nowLabel()
    }
  ])

  const transcriptEndRef = useRef<HTMLDivElement>(null)

  // Deploy Swarm 5-step wizard state
  const [wizardStep, setWizardStep] = useState(1)
  const [selectedTemplate, setSelectedTemplate] = useState<ConsoleTemplate>('client_kickoff')
  const [swarmTitle, setSwarmTitle] = useState('Client Kickoff')
  const [swarmObjective, setSwarmObjective] = useState(SWARM_TEMPLATES[0].defaultObjective)
  const [swarmDone, setSwarmDone] = useState(SWARM_TEMPLATES[0].defaultDone)
  const [swarmPriority, setSwarmPriority] = useState<MissionPriority>('high')
  const [topology, setTopology] = useState<SwarmTopology>('hierarchical')
  const [team, setTeam] = useState<string[]>(SWARM_TEMPLATES[0].defaultTeam)
  const [capabilities, setCapabilities] = useState<string[]>(SWARM_TEMPLATES[0].defaultCapabilities)
  const [deployError, setDeployError] = useState('')
  const [deployedMissionId, setDeployedMissionId] = useState<string | null>(null)
  const [studioTemplateId, setStudioTemplateId] = useState(PROMPT_TEMPLATES[0].id)
  const [studioVars, setStudioVars] = useState<Record<string, string>>(PROMPT_TEMPLATES[0].defaults)
  const [studioOutput, setStudioOutput] = useState('')
  const [studioBusy, setStudioBusy] = useState(false)
  const [studioMeta, setStudioMeta] = useState<{ inTok: number; outTok: number; sec: string } | null>(null)

  const activeStudioTemplate =
    PROMPT_TEMPLATES.find(t => t.id === studioTemplateId) ?? PROMPT_TEMPLATES[0]

  async function runPromptStudio() {
    if (studioBusy) return
    const rendered = activeStudioTemplate.template.replace(/\{(\w+)\}/g, (_, key: string) => studioVars[key] || `{${key}}`)

    setStudioBusy(true)
    const startMs = Date.now()

    try {
      const session = await getSupabase()?.auth.getSession()
      const token = session?.data.session?.access_token

      const response = await fetch('/api/mission-control/console', {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ command: rendered, target: 'nash' })
      })

      const data = (await response.json().catch(() => ({}))) as ConsoleApiResponse
      const outText = data.reply || data.error || 'No response.'
      const sec = ((Date.now() - startMs) / 1000).toFixed(1)

      setStudioOutput(outText)
      setStudioMeta({
        inTok: Math.max(12, Math.round(rendered.length / 4)),
        outTok: Math.max(8, Math.round(outText.length / 4)),
        sec
      })
    } finally {
      setStudioBusy(false)
    }
  }

  const dagPreview = useMemo(
    () => buildSwarmDagPreview(topology, team, swarmTitle),
    [topology, team, swarmTitle]
  )

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [transcript])

  function resolveTargetLabel(id: string) {
    if (id === 'all') return 'All Agents'

    return missionAssignees.find(a => a.id === id)?.department ?? id
  }

  async function handleConsoleSubmit(e: FormEvent) {
    e.preventDefault()
    const raw = commandInput.trim()

    if (!raw || busy || consoleBusy) return

    let effectiveTarget = target

    // Detect @agent mention at start or anywhere
    const mentionMatch = /@([a-z0-9-]+)/i.exec(raw)

    if (mentionMatch) {
      const mentioned = mentionMatch[1].toLowerCase()

      const found = missionAssignees.find(
        a => a.id.toLowerCase() === mentioned || a.department.toLowerCase().startsWith(mentioned)
      )

      if (found) {
        effectiveTarget = found.id
      }
    }

    const targetName = resolveTargetLabel(effectiveTarget)

    const userEntry: TranscriptEntry = {
      id: `u-${Date.now()}`,
      kind: 'user',
      target: targetName,
      text: raw,
      timestamp: nowLabel()
    }

    setTranscript(prev => [...prev, userEntry])
    setCommandInput('')
    setConsoleBusy(true)

    try {
      const session = await getSupabase()?.auth.getSession()
      const token = session?.data.session?.access_token

      const response = await fetch('/api/mission-control/console', {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          command: raw,
          target: effectiveTarget
        })
      })

      const data = (await response.json().catch(() => ({}))) as ConsoleApiResponse

      if (!response.ok) {
        setTranscript(prev => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            kind: 'error',
            target: 'ruOS',
            text:
              data.error ||
              data.message ||
              (response.status === 401 ? 'Sign in to use AI Console.' : 'Console command failed.'),
            timestamp: nowLabel()
          }
        ])

        return
      }

      if (data.missionId) {
        selectMission(data.missionId)
        void refreshAll()
      }

      setTranscript(prev => [
        ...prev,
        {
          id: `reply-${Date.now()}`,
          kind: data.missionId ? 'launch' : 'reply',
          target: targetName,
          text: data.reply || 'Command executed.',
          missionId: data.missionId,
          template: data.template,
          stats: data.stats,
          snapshot: data.snapshot,
          timestamp: nowLabel()
        }
      ])
    } catch (err) {
      setTranscript(prev => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          kind: 'error',
          target: 'ruOS',
          text: err instanceof Error ? err.message : 'Console service unavailable.',
          timestamp: nowLabel()
        }
      ])
    } finally {
      setConsoleBusy(false)
    }
  }

  function applyQuickTemplate(tpl: (typeof SWARM_TEMPLATES)[number]) {
    setSelectedTemplate(tpl.id)
    setSwarmTitle(tpl.title)
    setSwarmObjective(tpl.defaultObjective)
    setSwarmDone(tpl.defaultDone)
    setSwarmPriority(tpl.priority)
    setTopology(tpl.topology)
    setTeam(tpl.defaultTeam)
    setCapabilities(tpl.defaultCapabilities)
    setDeployError('')
    setDeployedMissionId(null)
    setWizardStep(1)
  }

  function toggleTeamMember(id: string) {
    setTeam(prev => {
      if (prev.includes(id)) return prev.filter(m => m !== id)
      if (prev.length >= 8) return prev

      return [...prev, id]
    })
  }

  function toggleCapability(cap: string) {
    setCapabilities(prev => {
      if (prev.includes(cap)) return prev.filter(c => c !== cap)
      if (prev.length >= 8) return prev

      return [...prev, cap]
    })
  }

  async function handleDeploySwarm() {
    if (busy || !swarmObjective.trim() || team.length === 0 || team.length > 8) return
    setDeployError('')

    const teamNames = team.map(id => missionAssignees.find(a => a.id === id)?.department ?? id).join(', ')

    const sourceContext = [
      `Deploy Swarm Wizard`,
      `Topology: ${topology}`,
      `Team: ${teamNames || 'Default'}`,
      `Capabilities: ${capabilities.join(', ') || 'Standard'}`
    ].join(' · ')

    const result = await submitMissionCommand({
      action: 'create',
      requestId: crypto.randomUUID(),
      template: selectedTemplate,
      title: swarmTitle.trim() || 'Swarm Mission',
      priority: swarmPriority,
      objective: swarmObjective.trim(),
      definitionOfDone: swarmDone.trim() || undefined,
      sourceContext,
      swarmConfig: {
        topology,
        team,
        capabilities
      }
    })

    if (!result.ok) {
      setDeployError(result.error || 'Failed to deploy swarm.')

      return
    }

    const newest = result.data?.missions[0]

    if (newest) {
      selectMission(newest.id)
      setDeployedMissionId(newest.id)
    }
  }

  const activeMissionsCount =
    missionsData?.missions.filter(m => !['completed', 'canceled'].includes(m.status)).length ?? 0

  return (
    <div className='mc-studio-view'>
      <header className='mc-studio-head'>
        <div>
          <span className='mc-studio-eyebrow'>ruOS · COMMAND &amp; ORCHESTRATION</span>
          <h2>AI Console &amp; Deploy Swarm.</h2>
        </div>

        <div className='mc-console-toggle' role='tablist' aria-label='Console mode'>
          <button
            type='button'
            role='tab'
            aria-selected={tab === 'console'}
            className={tab === 'console' ? 'is-active' : undefined}
            onClick={() => setTab('console')}
          >
            <Terminal size={15} aria-hidden='true' />
            AI Console
          </button>
          <button
            type='button'
            role='tab'
            aria-selected={tab === 'deploy'}
            className={tab === 'deploy' ? 'is-active' : undefined}
            onClick={() => setTab('deploy')}
          >
            <Rocket size={15} aria-hidden='true' />
            Deploy Swarm
          </button>
          <button
            type='button'
            role='tab'
            aria-selected={tab === 'studio'}
            className={tab === 'studio' ? 'is-active' : undefined}
            onClick={() => setTab('studio')}
          >
            <Sparkles size={15} aria-hidden='true' />
            Prompt Studio
          </button>
        </div>
      </header>

      {tab === 'console' && (
        <section className='mc-terminal-shell' aria-label='AI Console terminal'>
          <div className='mc-terminal-bar'>
            <div className='mc-terminal-dots' aria-hidden='true'>
              <span />
              <span />
              <span />
            </div>
            <span className='mc-terminal-title'>
              ruos://mission-control · {activeMissionsCount} active missions
            </span>
            <div className='mc-terminal-controls'>
              <label className='mc-terminal-target'>
                <span>Target</span>
                <select value={target} onChange={e => setTarget(e.target.value)} aria-label='Target agent'>
                  <option value='all'>All Agents</option>
                  {missionAssignees.map(a => (
                    <option key={a.id} value={a.id}>
                      @{a.id} · {a.department}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type='button'
                className='mc-terminal-clear'
                onClick={() =>
                  setTranscript([
                    {
                      id: `clr-${Date.now()}`,
                      kind: 'system',
                      target: 'ruOS',
                      text: 'Transcript cleared. Ready for next command.',
                      timestamp: nowLabel()
                    }
                  ])
                }
              >
                <Trash2 size={13} aria-hidden='true' /> Clear
              </button>
            </div>
          </div>

          <div className='mc-terminal-chips' aria-label='Slash command shortcuts'>
            {SLASH_COMMANDS.map(s => (
              <button
                key={s.cmd}
                type='button'
                className='mc-terminal-chip'
                onClick={() => setCommandInput(s.sample ? `${s.cmd} ${s.sample}` : s.cmd)}
              >
                <code>{s.cmd}</code>
                <span>{s.label}</span>
              </button>
            ))}
          </div>

          <div className='mc-terminal-log' role='log' aria-live='polite'>
            {transcript.map(entry => {
              const preview = extractSnapshotPreview(entry.snapshot)

              return (
                <div key={entry.id} className={`mc-terminal-line is-${entry.kind}`} style={{ flexDirection: 'column', alignItems: 'stretch', gap: '6px' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '8px' }}>
                    <span className='mc-terminal-time'>[{entry.timestamp}]</span>
                    <span className='mc-terminal-actor'>
                      {entry.kind === 'user' ? `you -> ${entry.target}` : entry.target}
                    </span>
                    {entry.template && (
                      <code style={{ color: '#9ba5c2', fontSize: '0.75rem' }}>[{entry.template}]</code>
                    )}
                    <span className='mc-terminal-msg' style={{ whiteSpace: 'pre-wrap' }}>
                      {entry.text}
                    </span>
                    {entry.missionId && (
                      <button
                        type='button'
                        className='mc-terminal-jump'
                        onClick={() => {
                          selectMission(entry.missionId!)
                          onNavigate('tasks')
                        }}
                      >
                        Open in Tasks <ArrowRight size={12} aria-hidden='true' />
                      </button>
                    )}
                  </div>

                  {entry.stats && (
                    <details className='mc-thread-trace' open>
                      <summary style={{ cursor: 'pointer', fontSize: '0.76rem', color: '#9ba5c2', fontWeight: 600 }}>
                        Execution trace · {entry.stats.activeMissions} active · {entry.stats.pendingApprovals} approvals · {entry.stats.blocked} blocked
                      </summary>
                      <div
                        aria-label='Live mission stats'
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: '8px',
                          marginTop: '6px',
                          fontSize: '0.75rem',
                          color: '#9ba5c2'
                        }}
                      >
                        <span>✓ Active: <strong style={{ color: '#e6ebf5' }}>{entry.stats.activeMissions}</strong></span>
                        <span>✓ Awaiting review: <strong style={{ color: '#f28a3d' }}>{entry.stats.awaitingReview}</strong></span>
                        <span>✓ Blocked: <strong style={{ color: '#f27474' }}>{entry.stats.blocked}</strong></span>
                        <span>✓ Pending approvals: <strong style={{ color: '#3cd096' }}>{entry.stats.pendingApprovals}</strong></span>
                      </div>
                    </details>
                  )}

                  {preview.items.length > 0 && (
                    <div
                      aria-label='Console snapshot preview'
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                        marginLeft: '14px',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        background: '#111522',
                        border: '1px solid rgb(148 163 199 / 16%)',
                        fontSize: '0.76rem'
                      }}
                    >
                      {preview.items.map((item, idx) => (
                        <div key={`${entry.id}-snap-${idx}`} style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span style={{ color: '#e6ebf5' }}>{item.title}</span>
                          {item.detail && <span style={{ color: '#9ba5c2' }}>{item.detail}</span>}
                          {item.id && (
                            <button
                              type='button'
                              className='mc-terminal-jump'
                              onClick={() => {
                                selectMission(item.id!)
                                onNavigate('tasks')
                              }}
                            >
                              Inspect <ArrowRight size={11} aria-hidden='true' />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
            <div ref={transcriptEndRef} />
          </div>

          <form className='mc-terminal-input-row' onSubmit={e => void handleConsoleSubmit(e)}>
            <span className='mc-terminal-prompt' aria-hidden='true'>
              $
            </span>
            <input
              type='text'
              value={commandInput}
              onChange={e => setCommandInput(e.target.value)}
              placeholder='Enter /status, /blockers, /outbound, /proposal, @marketing campaign, or any objective…'
              aria-label='AI Console command input'
              maxLength={1200}
            />
            <button type='submit' className='mc-terminal-send' disabled={busy || consoleBusy || !commandInput.trim()}>
              <Play size={14} aria-hidden='true' />
              {busy || consoleBusy ? 'Running…' : 'Execute'}
            </button>
          </form>
        </section>
      )}

      {tab === 'deploy' && (
        <div className='mc-deploy-layout'>
          <section className='mc-deploy-templates' aria-label='Quick-Start Templates'>
            <div className='mc-deploy-section-head'>
              <span>QUICK-START TEMPLATES</span>
              <p className='mc-note'>Select a blueprint to prefill the 5-step swarm deployment wizard.</p>
            </div>
            <div className='mc-template-grid'>
              {SWARM_TEMPLATES.map(tpl => {
                const active = selectedTemplate === tpl.id

                return (
                  <button
                    key={tpl.id}
                    type='button'
                    className={active ? 'mc-template-card is-active' : 'mc-template-card'}
                    onClick={() => applyQuickTemplate(tpl)}
                  >
                    <div className='mc-template-card-top'>
                      <Sparkles size={15} aria-hidden='true' />
                      <span>{tpl.topology}</span>
                    </div>
                    <strong>{tpl.title}</strong>
                    <p>{tpl.subtitle}</p>
                  </button>
                )
              })}
            </div>
          </section>

          <section className='mc-wizard-panel' aria-label='5-Step Swarm Wizard'>
            <nav className='mc-wizard-stepper' aria-label='Wizard steps'>
              {WIZARD_STEPS.map(s => {
                const state = wizardStep === s.step ? 'active' : wizardStep > s.step ? 'done' : 'pending'

                return (
                  <button
                    key={s.step}
                    type='button'
                    className={`mc-wizard-step is-${state}`}
                    onClick={() => setWizardStep(s.step)}
                  >
                    <span className='mc-wizard-num'>
                      {state === 'done' ? <Check size={12} aria-hidden='true' /> : s.step}
                    </span>
                    <span>{s.label}</span>
                  </button>
                )
              })}
            </nav>

            <div className='mc-wizard-body'>
              {wizardStep === 1 && (
                <div className='mc-wizard-pane'>
                  <h3>1. Mission Objective</h3>
                  <div className='mc-wizard-fields'>
                    <label>
                      Mission Title
                      <input
                        value={swarmTitle}
                        onChange={e => setSwarmTitle(e.target.value)}
                        maxLength={200}
                        placeholder='e.g. Acme Corp Onboarding Swarm'
                      />
                    </label>
                    <label>
                      Priority
                      <select
                        value={swarmPriority}
                        onChange={e => setSwarmPriority(e.target.value as MissionPriority)}
                      >
                        <option value='low'>Low</option>
                        <option value='normal'>Normal</option>
                        <option value='high'>High</option>
                        <option value='urgent'>Urgent</option>
                      </select>
                    </label>
                    <label className='mc-wizard-span'>
                      Objective
                      <textarea
                        rows={4}
                        value={swarmObjective}
                        onChange={e => setSwarmObjective(e.target.value)}
                        maxLength={3000}
                        placeholder='Describe what this swarm should accomplish…'
                      />
                    </label>
                    <label className='mc-wizard-span'>
                      Definition of Done
                      <input
                        value={swarmDone}
                        onChange={e => setSwarmDone(e.target.value)}
                        maxLength={3000}
                        placeholder='What does completed look like?'
                      />
                    </label>
                  </div>
                </div>
              )}

              {wizardStep === 2 && (
                <div className='mc-wizard-pane'>
                  <h3>2. Swarm Topology</h3>
                  <p className='mc-note'>Choose how agents coordinate and hand off intermediate artifacts.</p>
                  <div className='mc-topology-grid'>
                    {TOPOLOGIES.map(t => (
                      <button
                        key={t.id}
                        type='button'
                        className={topology === t.id ? 'mc-topology-card is-active' : 'mc-topology-card'}
                        onClick={() => setTopology(t.id)}
                      >
                        <Layers size={16} aria-hidden='true' />
                        <strong>{t.name}</strong>
                        <span>{t.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {wizardStep === 3 && (
                <div className='mc-wizard-pane'>
                  <h3>3. Assign Department Team</h3>
                  <p className='mc-note'>
                    Select 1–8 agents participating in this swarm ({team.length}/8 selected).
                  </p>
                  {team.length === 0 && (
                    <p className='mc-live-alert' role='alert'>
                      Select at least 1 agent to materialize the swarm DAG.
                    </p>
                  )}
                  <div className='mc-team-grid'>
                    {missionAssignees.map(agent => {
                      const active = team.includes(agent.id)

                      return (
                        <button
                          key={agent.id}
                          type='button'
                          className={active ? 'mc-team-card is-active' : 'mc-team-card'}
                          onClick={() => toggleTeamMember(agent.id)}
                        >
                          <Bot size={15} aria-hidden='true' />
                          <div>
                            <strong>{agent.department}</strong>
                            <span>@{agent.id}</span>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {wizardStep === 4 && (
                <div className='mc-wizard-pane'>
                  <h3>4. Capabilities &amp; Connectors</h3>
                  <p className='mc-note'>Grant tools and output channels for this swarm run.</p>
                  <div className='mc-cap-grid'>
                    {CAPABILITIES.map(cap => {
                      const active = capabilities.includes(cap)

                      return (
                        <button
                          key={cap}
                          type='button'
                          className={active ? 'mc-cap-pill is-active' : 'mc-cap-pill'}
                          onClick={() => toggleCapability(cap)}
                        >
                          <Cpu size={14} aria-hidden='true' />
                          <span>{cap}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {wizardStep === 5 && (
                <div className='mc-wizard-pane'>
                  <h3>5. Review &amp; Deploy</h3>
                  <div className='mc-plan-card' style={{ marginBottom: 14 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                      <strong>Execution Plan · {swarmTitle}</strong>
                      <span className='mc-pill mc-pill-subtle'>
                        {capabilities.length} sources · ~{Math.max(2, team.length * 2)} min
                      </span>
                    </div>
                    <ol style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6, fontSize: '0.84rem' }}>
                      {dagPreview.map(step => (
                        <li key={step.id}>
                          <strong>{step.title}</strong> · <span style={{ color: 'var(--mc-muted)' }}>@{step.assignee}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                  <dl className='mc-review-list'>
                    <div>
                      <dt>Template</dt>
                      <dd>{selectedTemplate}</dd>
                    </div>
                    <div>
                      <dt>Title &amp; Priority</dt>
                      <dd>
                        {swarmTitle} · <b>{swarmPriority.toUpperCase()}</b>
                      </dd>
                    </div>
                    <div>
                      <dt>Topology</dt>
                      <dd>{TOPOLOGIES.find(t => t.id === topology)?.name ?? topology}</dd>
                    </div>
                    <div>
                      <dt>Team ({team.length})</dt>
                      <dd>{team.map(id => missionAssignees.find(a => a.id === id)?.department ?? id).join(', ') || 'Default'}</dd>
                    </div>
                    <div>
                      <dt>Capabilities</dt>
                      <dd>{capabilities.join(', ') || 'Standard'}</dd>
                    </div>
                    <div>
                      <dt>Objective</dt>
                      <dd>{swarmObjective}</dd>
                    </div>
                  </dl>

                  <div style={{ marginTop: '14px' }}>
                    <div className='mc-deploy-section-head'>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <GitBranch size={14} aria-hidden='true' /> MATERIALIZED DAG PREVIEW ({dagPreview.length} STEPS)
                      </span>
                      <p className='mc-note'>
                        Exact assignment steps &amp; dependencies generated for {topology} topology.
                      </p>
                    </div>
                    {dagPreview.length > 0 ? (
                      <>
                        <MissionDag assignments={dagPreview} />
                        <ul
                          aria-label='Swarm DAG step dependencies'
                          style={{
                            margin: '8px 0 0',
                            padding: '10px 14px',
                            listStyle: 'none',
                            display: 'grid',
                            gap: '6px',
                            border: '1px solid var(--mc-line)',
                            borderRadius: '12px',
                            background: 'var(--mc-raised)',
                            fontSize: '0.82rem'
                          }}
                        >
                          {dagPreview.map((step, index) => {
                            const deps = step.dependsOn
                              .map(depId => dagPreview.find(d => d.id === depId)?.title ?? depId)
                              .join(', ')

                            return (
                              <li key={step.id}>
                                <strong>
                                  {index + 1}. {step.title}
                                </strong>{' '}
                                <span style={{ color: 'var(--mc-muted)' }}>
                                  (@{step.assignee} · {step.department})
                                </span>{' '}
                                — {deps ? `Depends on: ${deps}` : 'Root step (runs immediately)'}
                              </li>
                            )
                          })}
                        </ul>
                      </>
                    ) : (
                      <p className='mc-live-alert' role='alert'>
                        Select at least 1 team member in Step 3 to preview and deploy the DAG.
                      </p>
                    )}
                  </div>

                  {deployError && (
                    <p className='mc-live-alert' role='alert'>
                      {deployError}
                    </p>
                  )}

                  {deployedMissionId && (
                    <div className='mc-deploy-success' role='status'>
                      <CheckCircle2 size={16} aria-hidden='true' />
                      <span>Swarm deployed and queued in Mission Control.</span>
                      <button type='button' className='mc-btn-secondary' onClick={() => onNavigate('tasks')}>
                        View in Tasks
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <footer className='mc-wizard-foot'>
              <button
                type='button'
                className='mc-btn-ghost'
                disabled={wizardStep === 1}
                onClick={() => setWizardStep(s => Math.max(1, s - 1))}
              >
                <ChevronLeft size={15} aria-hidden='true' /> Back
              </button>

              {wizardStep < 5 ? (
                <button
                  type='button'
                  className='mc-btn-primary'
                  onClick={() => setWizardStep(s => Math.min(5, s + 1))}
                >
                  Next <ChevronRight size={15} aria-hidden='true' />
                </button>
              ) : (
                <button
                  type='button'
                  className='mc-btn-primary'
                  disabled={busy || !swarmObjective.trim() || team.length === 0 || team.length > 8}
                  onClick={() => void handleDeploySwarm()}
                >
                  <Rocket size={15} aria-hidden='true' />
                  {busy ? 'Deploying…' : 'Deploy Swarm'}
                </button>
              )}
            </footer>
          </section>
        </div>
      )}

      {tab === 'studio' && (
        <section className='mc-prompt-studio' aria-label='Prompt Template Studio'>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {PROMPT_TEMPLATES.map(tpl => (
                <button
                  key={tpl.id}
                  type='button'
                  className={tpl.id === studioTemplateId ? 'mc-btn-primary' : 'mc-btn-ghost'}
                  onClick={() => {
                    setStudioTemplateId(tpl.id)
                    setStudioVars(tpl.defaults)
                    setStudioOutput('')
                  }}
                >
                  {tpl.title}
                </button>
              ))}
            </div>
            <span className='mc-pill mc-pill-subtle'>{activeStudioTemplate.modelLabel}</span>
          </div>

          <div className='mc-prompt-preview-box'>
            {activeStudioTemplate.template.split(/(\{\w+\})/g).map((part, idx) => {
              const match = /^\{(\w+)\}$/.exec(part)

              if (!match) return <span key={idx}>{part}</span>
              const val = studioVars[match[1]] || part

              return (
                <span key={idx} className='mc-var-chip'>
                  {val}
                </span>
              )
            })}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
            {Object.keys(activeStudioTemplate.defaults).map(key => (
              <label key={key} style={{ display: 'grid', gap: 4, fontSize: '0.8rem', color: 'var(--mc-secondary)' }}>
                <code>{`{${key}}`}</code>
                <input
                  value={studioVars[key] ?? ''}
                  onChange={e => setStudioVars(prev => ({ ...prev, [key]: e.target.value }))}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 10,
                    border: '1px solid var(--mc-line)',
                    background: 'var(--mc-raised)',
                    color: 'var(--mc-ink)'
                  }}
                />
              </label>
            ))}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: '0.78rem', color: 'var(--mc-muted)' }}>
              ~{Math.max(12, Math.round(activeStudioTemplate.template.length / 4))} tokens in
            </span>
            <button type='button' className='mc-btn-primary' disabled={studioBusy} onClick={() => void runPromptStudio()}>
              <Play size={14} aria-hidden='true' />
              {studioBusy ? 'Running…' : 'Run template'}
            </button>
          </div>

          {studioOutput && (
            <div className='mc-prompt-preview-box' style={{ display: 'grid', gap: 8 }}>
              <strong style={{ fontSize: '0.8rem', color: 'var(--mc-muted)' }}>Output</strong>
              <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{studioOutput}</p>
              {studioMeta && (
                <div style={{ display: 'flex', gap: 14, fontSize: '0.75rem', color: 'var(--mc-muted)', fontFamily: 'var(--mc-mono)' }}>
                  <span>In: {studioMeta.inTok} tok</span>
                  <span>Out: {studioMeta.outTok} tok</span>
                  <span>Time: {studioMeta.sec}s</span>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
