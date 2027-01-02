// The pages of Mission Control and the address of every tab inside them.
// An address is `#page` or `#page/tab`; a page on its own opens its first tab.
export const VIEWS = [
  'home',
  'inbox',
  'pipeline',
  'tasks',
  'agents',
  'hermes',
  'workflows',
  'knowledge',
  'connections',
  'schedules',
  'analytics',
  'settings'
] as const

export type View = (typeof VIEWS)[number]

export const PIPELINE_SUB_TABS = ['leads', 'outreach', 'pipeline', 'clients', 'scorecard', 'upwork'] as const

export type PipelineSubTab = (typeof PIPELINE_SUB_TABS)[number]

export const VIEW_TABS = {
  home: [],
  inbox: ['alerts', 'approvals', 'incoming', 'outgoing'],
  pipeline: PIPELINE_SUB_TABS,
  tasks: ['board', 'missions'],
  agents: ['roster', 'health', 'governance', 'capabilities', 'workers'],
  hermes: [],

  // Workflows keeps its own addresses: `#workflows:<department>` and `#workflow:<mission>`.
  workflows: [],
  knowledge: ['documents', 'memory', 'briefs', 'templates'],
  connections: ['overview', 'tools'],
  schedules: [],
  analytics: ['overview', 'runs', 'spend', 'audit'],
  settings: ['appearance', 'runtime', 'always-on', 'safety']
} as const satisfies Record<View, readonly string[]>

export type TabOf<V extends View> = (typeof VIEW_TABS)[V][number]
export type ViewTab = { [V in View]: TabOf<V> }[View]

export type Route = {
  view: View
  tab: ViewTab | null
  missionId: string | null
  dept: string | null
}

export type RouteOptions = {
  tab?: ViewTab | null
  missionId?: string | null
  dept?: string | null
}

// Every address that ever worked, and where that content lives now.
const legacy: Record<string, string> = {
  overview: 'home',
  today: 'home',
  brief: 'home',
  activity: 'home',

  leads: 'pipeline/leads',
  outreach: 'pipeline/outreach',
  clients: 'pipeline/clients',
  scorecard: 'pipeline/scorecard',
  upwork: 'pipeline/upwork',

  map: 'agents',
  roster: 'agents',

  // Conversations split into Inbox and Ask Hermes
  conversations: 'hermes',
  chat: 'hermes',
  approvals: 'inbox/approvals',
  outbox: 'inbox/outgoing',

  // Notifications
  notifications: 'inbox',
  notes: 'inbox',
  waiting: 'inbox',

  flows: 'workflows',
  swarms: 'workflows',
  dag: 'workflows',
  canvas: 'workflows',

  missions: 'tasks/missions',
  timeline: 'tasks',
  board: 'tasks',

  content: 'knowledge',
  library: 'knowledge',
  know: 'knowledge',
  memory: 'knowledge/memory',
  prompts: 'knowledge/briefs',

  integrations: 'connections',
  links: 'connections',
  connectors: 'connections',

  automations: 'schedules',
  schedule: 'schedules',
  rhythms: 'schedules',
  autos: 'schedules',

  numbers: 'analytics',
  performance: 'analytics',
  subscriptions: 'analytics/spend',
  subs: 'analytics/spend',
  spend: 'analytics/spend',
  audit: 'analytics/audit',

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

function decode(value: string): string | null {
  try {
    return decodeURIComponent(value).trim() || null
  } catch {
    return value.trim() || null
  }
}

function isView(value: string): value is View {
  return (VIEWS as readonly string[]).includes(value)
}

/** The tab to show on a page: the one asked for, or the page's first tab. */
export function tabFor<V extends View>(view: V, tab: string | null | undefined): TabOf<V> {
  const tabs: readonly string[] = VIEW_TABS[view]

  return (tab && tabs.includes(tab) ? tab : tabs[0]) as TabOf<V>
}

/** The tab a bare `#page` address opens. `#pipeline` has always meant the deals board, not Leads. */
function bareTab(view: View): string | null {
  return view === 'pipeline' ? 'pipeline' : (VIEW_TABS[view][0] ?? null)
}

export function makeRoute(view: View, opts: RouteOptions = {}): Route {
  const missionId = view === 'workflows' ? opts.missionId?.trim() || null : null
  const dept = view === 'workflows' && !missionId ? opts.dept?.trim() || null : null

  return { view, tab: tabFor(view, opts.tab) ?? null, missionId, dept }
}

export function parseRoute(value: string | null | undefined): Route {
  const raw = stripHash(value)
  const lower = raw.toLowerCase()

  if (lower.startsWith('workflow:')) {
    return makeRoute('workflows', { missionId: decode(raw.slice('workflow:'.length)) })
  }

  if (lower.startsWith('workflows:')) {
    return makeRoute('workflows', { dept: decode(raw.slice('workflows:'.length)) })
  }

  // `:` is the separator older links use (`#pipeline:leads`).
  const [page, tab] = lower.split(/[/:]/, 2)

  if (isView(page)) return makeRoute(page, { tab: (tab || bareTab(page)) as ViewTab | null })

  return Object.hasOwn(legacy, page) ? parseRoute(legacy[page]) : makeRoute('home')
}

export function formatRoute({ view, tab, missionId, dept }: Route): string {
  if (view === 'workflows') {
    if (missionId) return `workflow:${encodeURIComponent(missionId)}`
    if (dept) return `workflows:${encodeURIComponent(dept)}`
  }

  return tab && tab !== bareTab(view) ? `${view}/${tab}` : view
}
