import type { AgentRun, HandOff, HandOffCheck, IconName, Place, PlaceState } from '@/lib/agent-run'

export type { AgentRun, HandOff, HandOffCheck, IconName, Place, PlaceState }

export type DashboardView =
  | 'home'
  | 'agents'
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
  inviteTeamMember: (name: string, role: string, access: string) => void
  updateTeamAccess: (id: string, access: string) => void
  updateSettings: (partial: Partial<DashboardSettings>) => void
  saveSettings: () => void
  resetDemo: () => void
  showToast: (msg: string) => void
  clearToast: () => void
}
