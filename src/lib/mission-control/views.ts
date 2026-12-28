export const VIEWS = [
  'home',
  'pipeline',
  'agents',
  'conversations',
  'workflows',
  'tasks',
  'knowledge',
  'prompts',
  'integrations',
  'automations',
  'analytics',
  'notifications',
  'audit',
  'settings'
] as const

export type View = (typeof VIEWS)[number]

export const PIPELINE_SUB_TABS = ['leads', 'outreach', 'pipeline', 'clients', 'scorecard', 'upwork'] as const
export type PipelineSubTab = (typeof PIPELINE_SUB_TABS)[number]

// Legacy hashes and bookmarks map cleanly onto the 14-page Mission Control v2 layout.
const legacy: Record<string, View> = {
  // Home
  overview: 'home',
  today: 'home',
  brief: 'home',
  activity: 'home',

  // Pipeline
  leads: 'pipeline',
  outreach: 'pipeline',
  clients: 'pipeline',
  scorecard: 'pipeline',
  upwork: 'pipeline',

  // Agents
  map: 'agents',
  roster: 'agents',

  // Conversations
  inbox: 'conversations',
  outbox: 'conversations',
  chat: 'conversations',
  approvals: 'conversations',

  // Workflows
  flows: 'workflows',
  swarms: 'workflows',
  dag: 'workflows',
  canvas: 'workflows',

  // Task Board
  missions: 'tasks',
  timeline: 'tasks',
  board: 'tasks',

  // Knowledge
  content: 'knowledge',
  library: 'knowledge',
  memory: 'knowledge',
  know: 'knowledge',

  // Integrations
  links: 'integrations',
  connectors: 'integrations',

  // Automations
  schedule: 'automations',
  rhythms: 'automations',
  autos: 'automations',

  // Analytics
  numbers: 'analytics',
  performance: 'analytics',
  subscriptions: 'analytics',
  subs: 'analytics',
  spend: 'analytics',

  // Notifications
  notes: 'notifications',
  waiting: 'notifications',

  // Removed views fall back to Home
  console: 'home',
  terminal: 'home',
  suite: 'home',
  products: 'home',
  launch: 'home'
}

function stripHash(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/^#/, '')
}

export function parseView(value: string | null | undefined): View {
  const raw = stripHash(value)

  if (!raw) return 'home'

  const lower = raw.toLowerCase()

  if (lower.startsWith('pipeline:')) return 'pipeline'
  if (lower.startsWith('workflow:') || lower.startsWith('workflows:')) return 'workflows'

  if ((VIEWS as readonly string[]).includes(lower)) return lower as View

  return Object.hasOwn(legacy, lower) ? legacy[lower] : 'home'
}

export function parsePipelineTab(hash: string | null | undefined): PipelineSubTab {
  const raw = stripHash(hash).toLowerCase()

  if (!raw) return 'leads'

  const candidate = raw.startsWith('pipeline:') ? raw.slice('pipeline:'.length) : raw

  if ((PIPELINE_SUB_TABS as readonly string[]).includes(candidate)) {
    return candidate as PipelineSubTab
  }

  return 'leads'
}

export function parseWorkflowMissionId(hash: string | null | undefined): string | null {
  const raw = stripHash(hash)

  if (!raw.toLowerCase().startsWith('workflow:')) return null

  const idPart = raw.slice('workflow:'.length).trim()

  if (!idPart) return null

  try {
    const decoded = decodeURIComponent(idPart).trim()

    return decoded || null
  } catch {
    return idPart
  }
}

export function parseWorkflowDept(hash: string | null | undefined): string | null {
  const raw = stripHash(hash)

  if (!raw.toLowerCase().startsWith('workflows:')) return null

  const part = raw.slice('workflows:'.length).trim()

  if (!part) return null

  try {
    const decoded = decodeURIComponent(part).trim()

    return decoded || null
  } catch {
    return part
  }
}

export function formatViewHash(
  view: View,
  opts?: { pipelineTab?: PipelineSubTab; missionId?: string | null; dept?: string | null }
): string {
  if (view === 'pipeline' && opts?.pipelineTab && opts.pipelineTab !== 'pipeline') {
    return `pipeline:${opts.pipelineTab}`
  }

  if (view === 'workflows') {
    if (opts?.missionId?.trim()) return `workflow:${encodeURIComponent(opts.missionId.trim())}`
    if (opts?.dept?.trim()) return `workflows:${encodeURIComponent(opts.dept.trim())}`
  }

  return view
}
