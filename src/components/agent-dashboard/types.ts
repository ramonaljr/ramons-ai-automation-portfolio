import type { AgentRun, HandOff, HandOffCheck, IconName, Place, PlaceState } from '@/lib/agent-run'

export type { AgentRun, HandOff, HandOffCheck, IconName, Place, PlaceState }

export type DashboardView =
  | 'home'
  | 'agents'
  | 'brain'
  | 'chat'
  | 'flows'
  | 'kanban'
  | 'know'
  | 'prompts'
  | 'links'
  | 'autos'
  | 'numbers'
  | 'team'
  | 'notes'
  | 'audit'
  | 'settings'

export type TaskStartMode = 'play' | 'waiting' | 'step0'

export type TaskStatus = 'waiting' | 'working' | 'approved' | 'done'

export type SubNodeKind = 'model' | 'memory' | 'tool' | 'rule'

export type NodeSubNode = {
  id: string
  label: string
  detail: string
  kind: SubNodeKind
  icon: 'cpu' | 'sheet' | 'shield' | 'file' | 'book'
}

export type GroupFrameTone = 'swarm' | 'checks' | 'approval'

export type NodeGroupFrame = {
  id: string
  title: string
  subtitle: string
  placeIds: string[]
  tone: GroupFrameTone
}

export type TaskRun = {
  id: string
  deptSlug: string
  title: string
  customer: string
  summary: string
  status: TaskStatus
  isPrimary: boolean
  badgeLabel: string
  startedLabel: string
  run: AgentRun
  subNodes: Record<string, NodeSubNode[]>
  groupFrames: NodeGroupFrame[]
  notes?: string
}

export type RoleRecord = {
  id: string
  name: string
  does: string
  kind: 'ai' | 'automation'
  icon: IconName
  deptSlug: string
  deptName: string
  score: number
  weeklyWork: number
  run: AgentRun
}

export type NavItem = {
  id: DashboardView
  label: string
  icon: string
  count?: number
  showUnreadBadge?: boolean
  showProposedBadge?: boolean
}

export type NavGroup = {
  title: string
  items: NavItem[]
}

export type ToneKey = 'g' | 'k' | 'w' | 'n'

export type GradeInfo = {
  label: 'Great' | 'Good' | 'Watch'
  tone: 'g' | 'k' | 'w'
  color: string
}

export type KanbanColumnId = 'q' | 'w' | 'r' | 'n' | 'd'

export type KanbanTask = {
  id: string
  column: KanbanColumnId
  title: string
  roleName: string
  deptSlug: string
  canvasId: string
  meta: string
  progress?: number
  approvalId?: string
}

export type ChatMessage = {
  sender: string
  text: string
  fromCustomer: boolean
}

export type ChatThread = {
  id: string
  customer: string
  preview: string
  time: string
  statusLabel: string
  statusTone: 'g' | 'k' | 'w'
  deptSlug: string
  canvasId: string
  channel: string
  handledBy: string
  avatarColor: string
  linkedApprovalId?: string
  messages: ChatMessage[]
}

export type NotificationItem = {
  id: string
  deptSlug: string
  canvasId: string
  kind: 'you' | 'check' | 'news'
  title: string
  summary: string
  time: string
  approvalId?: string
}

export type KnowledgeSource = {
  id: string
  name: string
  summary: string
  kind: 'sheet' | 'doc'
  usedBy: string
  lastRead: string
  previewColumns: string[]
  previewRows: string[][]
}

export type PromptRecord = {
  id: string
  roleName: string
  deptSlug: string
  icon: IconName
  instructions: string
  inputs: string[]
  guardrail: string
}

export type IntegrationItem = {
  id: string
  name: string
  summary: string
  group: 'msg' | 'data' | 'run'
  defaultConnected: boolean
  icon: string
  tint: string
}

export type AutomationMeta = {
  trigger: string
  does: string
  lastRun: string
}

export type TeamMember = {
  id: string
  name: string
  role: string
  summary: string
  access: string
  lastSeen: string
  group: 'owner' | 'guest'
  active: boolean
  avatarColor: string
}

export type ActivityItem = {
  id: string
  title: string
  deptSlug: string
  deptName: string
  width: number
}

export type UpcomingDepartment = {
  slug: string
  name: string
  summary: string
  aiCount: number
  automationCount: number
}

export type AuditRow = {
  id: string
  time: string
  actorName: string
  actorKind: Place['kind']
  actorIcon: IconName
  title: string
  deptSlug: string
  deptName: string
  resultLabel: 'Done' | 'Sent back' | 'To owner'
  resultTone: 'g' | 'w' | 'k'
}

export type DashboardSettings = {
  companyName: string
  language: string
  workingDays: string
  slackAlerts: boolean
  emailSummary: boolean
  quietHours: boolean
  paidModels: boolean
  creativity: number
  retryOnce: boolean
  maxSendBacks: string
  waitDays: string
}

export type NewRequestInput = {
  customer: string
  deptSlug: string
  message: string
}

export type DashboardStoreValue = {
  view: DashboardView
  flowDepartment: string
  activeTaskId: string | null
  taskStartMode: TaskStartMode
  approvedIds: Set<string>
  readNoteIds: Set<string>
  notifications: NotificationItem[]
  queuedTasks: KanbanTask[]
  chatThreads: ChatThread[]
  activeChatId: string
  takeoverChatIds: Set<string>
  pausedAutos: Set<string>
  automationLastRun: Record<string, string>
  connectedIntegrations: Set<string>
  teamMembers: TeamMember[]
  settings: DashboardSettings
  sessionAuditEvents: AuditRow[]
  toast: string | null
  unreadCount: number
  pendingApprovalCount: number
  ownerRules: OwnerRuleItem[]
  learnedMemories: MemoryFact[]
  proposedMemories: ProposedMemory[]
  pendingProposedCount: number
  pausedSchedules: Set<string>
  scheduleLastRun: Record<string, string>
  emergencyPaused: boolean
  governanceState: Record<string, boolean>
  goView: (view: DashboardView) => void
  openSwarm: (deptSlug: string) => void
  openTaskCanvas: (taskId: string, mode?: TaskStartMode) => void
  openChat: (chatId: string) => void
  approveTask: (taskIdOrDeptSlug: string) => void
  isApproved: (taskIdOrDeptSlug: string) => boolean
  markNoteRead: (id: string) => void
  markAllNotesRead: () => void
  addQueuedTask: (title: string, roleName: string, deptSlug: string) => void
  submitNewRequest: (input: NewRequestInput) => void
  addChatNote: (chatId: string, text: string) => void
  toggleChatTakeover: (chatId: string) => void
  toggleAutomation: (roleName: string) => void
  recordAutomationRun: (roleName: string) => void
  connectIntegration: (name: string) => void
  disconnectIntegration: (name: string) => void
  promptNotes: Record<string, string>
  savePromptNote: (roleName: string, deptSlug: string, instructions: string) => void
  inviteTeamMember: (name: string, role: string, access: string) => void
  updateTeamAccess: (id: string, access: string) => void
  updateSettings: (partial: Partial<DashboardSettings>) => void
  saveSettings: () => void
  addOwnerRule: (title: string, rule: string, category: string) => void
  updateOwnerRule: (id: string, rule: string) => void
  removeOwnerRule: (id: string) => void
  addLearnedMemory: (text: string, scope: string) => void
  removeLearnedMemory: (id: string) => void
  approveProposedMemory: (id: string) => void
  rejectProposedMemory: (id: string) => void
  toggleSchedule: (id: string) => void
  runScheduleNow: (id: string) => void
  toggleEmergencyPause: () => void
  toggleGovernanceSwitch: (id: string) => void
  resetDemo: () => void
  showToast: (msg: string) => void
  clearToast: () => void
}

export type OwnerRuleItem = {
  id: string
  title: string
  rule: string
  category: string
  locked?: boolean
}

export type ClientIndexRecord = {
  id: string
  name: string
  tag: string
  summary: string
  preference: string
  updatedAt: string
}

export type AlreadyReportedItem = {
  id: string
  eventKey: string
  summary: string
  reportedBy: string
  reportedAt: string
  status: 'Sent' | 'Held' | 'Logged'
}

export type MemoryFact = {
  id: string
  text: string
  scope: string
  sourceRole: string
  savedAt: string
  confidence: 'Verified' | 'Approved' | 'Pinned'
}

export type ProposedMemory = {
  id: string
  text: string
  scope: string
  sourceRole: string
  reason: string
  proposedAt: string
}

export type ScheduleItem = {
  id: string
  name: string
  cadence: string
  cron: string
  does: string
  deptSlug: string
  nextRun: string
  lastRun: string
  activeByDefault: boolean
}

export type GovernanceSwitch = {
  id: string
  label: string
  description: string
  scope: string
  defaultOn: boolean
  locked?: boolean
}

export type EvalMetric = {
  id: string
  ruleName: string
  deptName: string
  passed: number
  total: number
  caughtBeforeApproval: number
  note: string
}

export type AskTeamPreset = {
  id: string
  question: string
  answeredBy: string
  answer: string
  citedLayers: string[]
  ruleChecks: string[]
  relatedTaskId?: string
}

export type DemoBrainPack = {
  summary: string
  ownerRules: OwnerRuleItem[]
  clientIndex: ClientIndexRecord[]
  alreadyReported: AlreadyReportedItem[]
  learnedMemories: MemoryFact[]
  proposedMemories: ProposedMemory[]
  schedules: ScheduleItem[]
  governanceSwitches: GovernanceSwitch[]
  evalMetrics: EvalMetric[]
  askPresets: AskTeamPreset[]
}

export type BusyStripItem = {
  roleName: string
  doing: string
  progress: number
  status: string
  tone: 'g' | 'k' | 'w' | 'n'
  canvasId: string
}

export type MessageChannelItem = {
  label: string
  count: number
  color: string
}

export type AvgStepTimeItem = {
  label: string
  seconds: number
  color: string
}

export type DashboardCanvasTheme = {
  accent: string
  accentSoft: string
  accentBg: string
  accentBorder: string
  accentBorderStrong: string
  accentInk: string
  accentInkMuted: string
  accentFrameBg: string
  accentChipBg: string
  accentChipBorder: string
  accentChipInk: string
  accentDash: string
  accentDashWire: string
  olive: string
  ink: string
  inkHover: string
  text: string
  textMuted: string
  bg: string
  surface: string
  surfaceAlt: string
  surfaceSoft: string
  tabTrack: string
  dot: string
  dotSwarm: string
  hair: string
  line: string
  borderCard: string
  good: string
  goodBg: string
  goodBorder: string
  wait: string
  waitBg: string
  waitSurface: string
  waitBorder: string
  waitStrong: string
  waitPill: string
  bad: string
  badBg: string
  badWire: string
  badWireSoft: string
  badBorder: string
  checksFrameBg: string
  checksFrameBorder: string
  approvalFrameBg: string
  approvalFrameBorder: string
  approvalFrameTitle: string
  approvalFrameSub: string
  chartDotOpacity: number
  minimapSwarmBg: string
  minimapChecksBg: string
  minimapApprovalBg: string
  minimapIdleFill: string
  minimapViewportFill: string
  gradeGoodColor: string
  gradeWatchColor: string
  chartCompareText: string
  darkDeptText: string
}

export type DashboardCopy = {
  home: {
    description: string
    watchCtaLabel: string
    approvedKpiTitle: string
    approvedKpiSub: string
    rightFirstTimePct: number
    todayRightFirstTimeLabel: string
    loadFooter: string
    requestModalTitle: string
    requestModalDesc: string
    requestNameLabel: string
    requestNamePlaceholder: string
    requestMessagePlaceholder: string
  }
  agents: {
    description: string
    builtKpiDetail: string
    builtSparkline: number[]
    modalTitle: string
    modalDesc: string
    modalFooterNote: string
  }
  chat: {
    description: string
    sampleCustomerLabel: string
    ownerLabel: string
  }
  workflows: {
    swarmDescription: string
    swarmModelBadge: string
    swarmFooterTitle: string
    swarmFooterBody: string
    canvasCustomerLabel: string
    bookedStatusDeptSlug: string
    bookedStatusLabel: string
    defaultAppLabel: string
    approvalToastEmail: string
    ownerActorLabel?: string
  }
  kanban: {
    description: string
    modalTitle: string
    modalDesc: string
    modalTitlePlaceholder: string
  }
  know: {
    description: string
    readTodayCount: number
    readTodayDetail: string
    readTodaySparkline: number[]
    keptInValue: string
    keptInDetail: string
    whyTitle: string
    whyBody: string
    whyRows: { label: string; value: string }[]
    addModalTitle: string
    addModalDesc: string
    addModalSheetsTitle: string
    addModalSheetsBody: string
    addModalDocsTitle: string
    addModalDocsBody: string
    addModalFooter: string
  }
  prompts: {
    description: string
    defaultSelectedIndex: number
    draftModalRole: string
    draftModalDept: string
    draftModalText: string
    draftModalGuardrail: string
  }
  links: {
    description: string
    addModalDesc: string
    addModalFooter: string
  }
  autos: {
    description: string
    totalDetail: string
    defaultLatestName: string
    defaultLatestFallbackTime: string
  }
  analytics: {
    description: string
    caught7d: string
    caught14d: string
    caught7dBars: number[]
    caught14dBars: number[]
    avgStepValue: string
    avgStepDetail: string
    rightFirstTime7d: number
    rightFirstTime14d: number
    rightFirstTimeDelta7d: string
    rightFirstTimeDelta14d: string
    workByDeptDesc: string
    channelsSubtitle7d: string
    channelsSubtitle14d: string
    channelsHeading?: string
    approvalOwnerLabel?: string
    deptShortLabels?: Record<string, string>
  }
  brain?: {
    ownerRulesHeading?: string
    clientIndexHeading?: string
    clientNoun?: string
  }
  team: {
    description: string
    invitePlaceholder: string
    changeModalDesc: string
    inviteModalDesc: string
    defaultHelperRole: string
    defaultHelperAccessFallback: string
    ownerRoleHeading?: string
  }
  notes: {
    description: string
    deptIcons?: Record<string, string>
  }
  audit: {
    description: string
  }
  settings: {
    description: string
    languageOptions: string[]
    safetyCheckTitle: string
    safetyCheckDesc: string
  }
}

export type DashboardDataset = {
  id: string
  storageKey: string
  themeClass: string
  brandName: string
  brandSubtitle: string
  brandIcon: string
  ownerLabel: string
  ownerDisplayName: string
  backHref: string
  backLabel: string
  sampleNotice: string
  exportFilename: string
  heroTaskId: string
  defaultDeptSlug: string
  defaultChatId: string
  avatarColors: string[]
  darkDeptSlugs: string[]
  deptHues: Record<string, string>
  deptDefaultHandler: Record<string, string>
  deptToPrimaryTask: Record<string, string>
  deptAliases?: Record<string, string>
  canvasTheme: DashboardCanvasTheme
  helperAccessOptions: readonly string[]
  roleKindLabel: Record<'source' | 'ai' | 'automation' | 'person' | 'app', string>
  days: readonly string[]
  weekByDept: Record<string, number[]>
  lastWeekSeries: number[]
  perDay: number[]
  weekTotal: number
  lastWeekTotal: number
  plannedTotalRoles: number
  plannedAiAgents: number
  plannedAutomations: number
  builtRolesCount: number
  roleCounts: { ai: number; automation: number }
  runs: AgentRun[]
  roles: RoleRecord[]
  aiAgents: RoleRecord[]
  automations: RoleRecord[]
  topRoles: RoleRecord[]
  subNodesByDept: Record<string, Record<string, NodeSubNode[]>>
  groupFramesByDept: Record<string, NodeGroupFrame[]>
  taskRuns: TaskRun[]
  approvalTaskIds: readonly string[]
  initialApprovedIds: readonly string[]
  initialSettings: DashboardSettings
  initialChatThreads: ChatThread[]
  kanbanColumns: { id: KanbanColumnId; label: string }[]
  initialKanbanTasks: KanbanTask[]
  busyStrips: BusyStripItem[]
  initialNotifications: NotificationItem[]
  knowledgeSources: KnowledgeSource[]
  prompts: PromptRecord[]
  integrations: IntegrationItem[]
  automationMeta: Record<string, AutomationMeta>
  initialTeamMembers: TeamMember[]
  activityFeed: ActivityItem[]
  messageChannels: MessageChannelItem[]
  avgStepTimes: AvgStepTimeItem[]
  navGroups: NavGroup[]
  brain: DemoBrainPack
  copy: DashboardCopy
}
