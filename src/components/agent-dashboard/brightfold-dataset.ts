import { BRIGHTFOLD_BRAIN } from './brightfold-brain'
import {
  ACTIVITY_FEED,
  AI_AGENTS,
  APPROVAL_TASK_IDS,
  AUTOMATIONS,
  AUTOMATION_META,
  AVG_STEP_TIMES,
  BUILT_ROLES_COUNT,
  BUSY_STRIPS,
  DAYS,
  DEPT_HUES,
  GROUP_FRAMES_BY_DEPT,
  HELPER_ACCESS_OPTIONS,
  INITIAL_APPROVED_IDS,
  INITIAL_CHAT_THREADS,
  INITIAL_KANBAN_TASKS,
  INITIAL_NOTIFICATIONS,
  INITIAL_SETTINGS,
  INITIAL_TEAM_MEMBERS,
  INTEGRATIONS,
  KANBAN_COLUMNS,
  KNOWLEDGE_SOURCES,
  LAST_WEEK_SERIES,
  LAST_WEEK_TOTAL,
  MESSAGE_CHANNELS,
  NAV_GROUPS,
  PER_DAY,
  PLANNED_AI_AGENTS,
  PLANNED_AUTOMATIONS,
  PLANNED_TOTAL_ROLES,
  PROMPTS,
  ROLE_COUNTS,
  ROLE_KIND_LABEL,
  ROLES,
  SAMPLE_NOTICE,
  STAGE1_RUNS,
  SUB_NODES_BY_DEPT,
  TASK_RUNS,
  TOP_ROLES,
  WEEK_BY_DEPT,
  WEEK_TOTAL
} from './data'
import type { DashboardDataset } from './types'

export const BRIGHTFOLD_DATASET: DashboardDataset = {
  id: 'brightfold',
  storageKey: 'bfs-demo-v3',
  themeClass: '',
  brandName: 'Brightfold Solar',
  brandSubtitle:
    'Sales, Operations, Finance, Marketing, and Customer care — 10 AI agents and 10 fixed automations.',
  brandIcon: 'Sun',
  ownerLabel: 'You, the owner',
  ownerDisplayName: 'You',
  backHref: '/#work-agents',
  backLabel: 'Back to portfolio',
  sampleNotice: SAMPLE_NOTICE,
  exportFilename: 'brightfold-solar-audit-sample.csv',
  heroTaskId: 'sales-dana',
  defaultDeptSlug: 'sales',
  defaultChatId: 'dana-sales',
  avatarColors: ['#d0ee7e', '#f7c3ab', '#f3dc9b', '#cfd9b0', '#dcd9d0'],
  darkDeptSlugs: ['operations'],
  deptHues: DEPT_HUES,
  deptDefaultHandler: {
    sales: 'Lead',
    operations: 'Crew notes',
    finance: 'Deposit invoice',
    marketing: 'Content writer',
    'customer-care': 'Support replies'
  },
  deptToPrimaryTask: {
    sales: 'sales-dana',
    operations: 'ops-dana',
    finance: 'fin-dana',
    marketing: 'mkt-dana',
    'customer-care': 'care-dana',
    care: 'care-dana'
  },
  deptAliases: {
    care: 'customer-care'
  },
  canvasTheme: {
    accent: '#d0ee7e',
    accentSoft: '#eef7d6',
    accentBg: '#f7fce8',
    accentBorder: '#cfe49a',
    accentBorderStrong: '#cbe093',
    accentInk: '#364715',
    accentInkMuted: '#5e7328',
    accentFrameBg: 'rgba(243, 248, 228, 0.72)',
    accentChipBg: '#f8fbf0',
    accentChipBorder: '#e3e9d2',
    accentChipInk: '#4a5233',
    accentDash: '#dce7bc',
    accentDashWire: '#7d9242',
    olive: '#93a955',
    ink: '#252523',
    inkHover: '#3d3c39',
    text: '#66645e',
    textMuted: '#9e9b93',
    bg: '#f1f0eb',
    surface: '#f7f6f1',
    surfaceAlt: '#faf9f6',
    surfaceSoft: '#efeee9',
    tabTrack: '#e7e5de',
    dot: '#c9c6bc',
    dotSwarm: '#d3d0c8',
    hair: '#e9e7e1',
    line: '#cfccc4',
    borderCard: '#dedbd3',
    good: '#2c6b39',
    goodBg: '#e4f3e5',
    goodBorder: '#b9dfb9',
    wait: '#7a4d06',
    waitBg: '#fde7bd',
    waitSurface: '#fff8e6',
    waitBorder: '#efd08a',
    waitStrong: '#e0a63a',
    waitPill: '#f3cf6d',
    bad: '#a3341c',
    badBg: '#fde2d8',
    badWire: '#e07a56',
    badWireSoft: '#e7bba9',
    badBorder: '#f59a73',
    checksFrameBg: 'rgba(247, 245, 240, 0.85)',
    checksFrameBorder: '#d4d0c5',
    approvalFrameBg: 'rgba(255, 247, 228, 0.78)',
    approvalFrameBorder: '#ebd296',
    approvalFrameTitle: '#6a4405',
    approvalFrameSub: '#806839',
    chartDotOpacity: 0.2,
    minimapSwarmBg: '#eef5dc',
    minimapChecksBg: '#f0eee8',
    minimapApprovalBg: '#fdf3da',
    minimapIdleFill: '#d4d1c8',
    minimapViewportFill: 'rgba(208, 238, 126, 0.16)',
    gradeGoodColor: '#e0b13f',
    gradeWatchColor: '#f07f50',
    chartCompareText: '#c9c7c0',
    darkDeptText: '#ffffff'
  },
  helperAccessOptions: HELPER_ACCESS_OPTIONS,
  roleKindLabel: ROLE_KIND_LABEL,
  days: DAYS,
  weekByDept: WEEK_BY_DEPT,
  lastWeekSeries: LAST_WEEK_SERIES,
  perDay: PER_DAY,
  weekTotal: WEEK_TOTAL,
  lastWeekTotal: LAST_WEEK_TOTAL,
  plannedTotalRoles: PLANNED_TOTAL_ROLES,
  plannedAiAgents: PLANNED_AI_AGENTS,
  plannedAutomations: PLANNED_AUTOMATIONS,
  builtRolesCount: BUILT_ROLES_COUNT,
  roleCounts: ROLE_COUNTS,
  runs: STAGE1_RUNS,
  roles: ROLES,
  aiAgents: AI_AGENTS,
  automations: AUTOMATIONS,
  topRoles: TOP_ROLES,
  subNodesByDept: SUB_NODES_BY_DEPT,
  groupFramesByDept: GROUP_FRAMES_BY_DEPT,
  taskRuns: TASK_RUNS,
  approvalTaskIds: APPROVAL_TASK_IDS,
  initialApprovedIds: [...INITIAL_APPROVED_IDS],
  initialSettings: INITIAL_SETTINGS,
  initialChatThreads: INITIAL_CHAT_THREADS,
  kanbanColumns: KANBAN_COLUMNS,
  initialKanbanTasks: INITIAL_KANBAN_TASKS,
  busyStrips: BUSY_STRIPS,
  initialNotifications: INITIAL_NOTIFICATIONS,
  knowledgeSources: KNOWLEDGE_SOURCES,
  prompts: PROMPTS,
  integrations: INTEGRATIONS,
  automationMeta: AUTOMATION_META,
  initialTeamMembers: INITIAL_TEAM_MEMBERS,
  activityFeed: ACTIVITY_FEED,
  messageChannels: MESSAGE_CHANNELS,
  avgStepTimes: AVG_STEP_TIMES,
  navGroups: NAV_GROUPS,
  brain: BRIGHTFOLD_BRAIN,
  copy: {
    home: {
      description: `Here is how Brightfold Solar's week is going across all ${STAGE1_RUNS.length} departments (${BUILT_ROLES_COUNT} sample roles: ${ROLE_COUNTS.ai} AI agents, ${ROLE_COUNTS.automation} automations).`,
      watchCtaLabel: "Watch Dana's quote get checked & fixed",
      approvedKpiTitle: 'Quotes & plans approved',
      approvedKpiSub: 'in 5 depts',
      rightFirstTimePct: 94,
      todayRightFirstTimeLabel: '94% right first time',
      loadFooter: `Sample week across all ${STAGE1_RUNS.length} Brightfold Solar departments.`,
      requestModalTitle: 'New quote request',
      requestModalDesc:
        'Add a sample customer request. It appears in Conversations, Task Board (Queued), Notifications, and Audit Logs.',
      requestNameLabel: 'Customer name',
      requestNamePlaceholder: 'e.g. Jordan Patel',
      requestMessagePlaceholder: 'Ask about solar panels, a battery, or a site visit...'
    },
    agents: {
      description: `${AI_AGENTS.length} sample agents that read, write, and check across all ${STAGE1_RUNS.length} Brightfold Solar departments (plus ${ROLE_COUNTS.automation} automations for ${BUILT_ROLES_COUNT} total roles).`,
      builtKpiDetail: `All ${STAGE1_RUNS.length} solar departments covered`,
      builtSparkline: [4, 9, 13, 16, 18, 20, 20],
      modalTitle: 'How Brightfold Solar adds an agent',
      modalDesc: `All ${BUILT_ROLES_COUNT} sample roles (${ROLE_COUNTS.ai} AI agents and ${ROLE_COUNTS.automation} automations) across the ${STAGE1_RUNS.length} solar departments are shown here.`,
      modalFooterNote:
        'Sample overview only. Additional specialist solar agents are defined and tested in Hermes with strict tool-free guardrails before joining a workflow.'
    },
    chat: {
      description: 'Sample customer messages across all 5 solar departments, and which role picked each one up.',
      sampleCustomerLabel: 'Sample customer',
      ownerLabel: 'You (owner)'
    },
    workflows: {
      swarmDescription:
        'Level 1 overview: see which AI agents work together, which fixed n8n checks guard the output, and open any task to replay its full horizontal workflow.',
      swarmModelBadge: 'Uses free model + rules',
      swarmFooterTitle: `All ${STAGE1_RUNS.length} Brightfold Solar departments work together`,
      swarmFooterBody: `Every department below is modeled as a sample workflow (${BUILT_ROLES_COUNT} roles total: ${ROLE_COUNTS.ai} AI agents and ${ROLE_COUNTS.automation} fixed n8n automations). Nothing runs live or sends to a customer without your approval.`,
      canvasCustomerLabel: 'Customer',
      bookedStatusDeptSlug: 'operations',
      bookedStatusLabel: 'Booked',
      defaultAppLabel: 'app',
      approvalToastEmail: 'Approved in this sample. Reply saved as a draft in Gmail.'
    },
    kanban: {
      description:
        'Every Brightfold Solar task from queued to done across all 5 departments. Click any card or Review button to open its department workflow.',
      modalTitle: 'New queued task',
      modalDesc: 'Add a sample task to the Queued column. It persists in this browser session and logs to Audit Logs.',
      modalTitlePlaceholder: 'e.g. Check battery stock for Cedar Ave'
    },
    know: {
      description: 'The facts your Brightfold Solar roles may use. If it is not in here, they may not promise it.',
      readTodayCount: 41,
      readTodayDetail: 'By Brightfold Solar roles',
      readTodaySparkline: [3, 5, 4, 7, 6, 9, 7],
      keptInValue: 'Google',
      keptInDetail: 'Sheets and Docs',
      whyTitle: 'Why this matters',
      whyBody:
        'Dana mentioned $8,200 for the 10 kWh battery while our price list says $9,800. Price check caught the mismatch on draft 1 and sent it back. Draft 2 corrected quote BF-1042 to $17,700 and passed 5/5 checks before pausing for your review in Slack.',
      whyRows: [
        { label: 'Checked against', value: 'Price list' },
        { label: 'Caught by', value: 'Price check' },
        { label: 'Reached Dana', value: 'No' }
      ],
      addModalTitle: 'Add a knowledge source',
      addModalDesc:
        'In a live Brightfold Solar workspace, approved facts stay in Google Sheets and Google Docs so your team can update a price or rule once.',
      addModalSheetsTitle: 'Google Sheets (fixed facts)',
      addModalSheetsBody:
        'Solar price lists, panel and battery stock, electrical permit lead times, and crew site visit slots are read directly by n8n automations.',
      addModalDocsTitle: 'Google Docs (plain guidance)',
      addModalDocsBody:
        'Solar and battery warranty terms and plain-English writing guides give AI agents clear limits on what they may promise.',
      addModalFooter: 'Sample dashboard only. No Google Drive account is connected here.'
    },
    prompts: {
      description: `The written instructions behind the ${PROMPTS.length} Brightfold Solar AI agents across all ${STAGE1_RUNS.length} departments.`,
      defaultSelectedIndex: 4,
      draftModalRole: 'Solar follow-up drafter',
      draftModalDept: 'sales',
      draftModalText:
        'You write a short solar follow-up check-in two days after a panel and battery quote draft is approved.',
      draftModalGuardrail:
        'Never send messages directly or promise solar or battery prices outside the Price list.'
    },
    links: {
      description: 'The tools Brightfold Solar uses across Sales, Operations, Finance, Marketing, and Customer care.',
      addModalDesc:
        "These tools are connected in Ramon's n8n stack and available for live client builds. In this sample solar company, external writes stay safely on Google Sheets and Gmail drafts until you connect a client workspace.",
      addModalFooter:
        'Every connection uses least-privilege access: Gmail can only create drafts, and no connector can send messages or change prices without approval.'
    },
    autos: {
      description: `${AUTOMATIONS.length} plain rules across all 5 departments (dates, stock, permits, invoices, schedules, and price sums). No AI inside these steps, so the same input gives the same answer.`,
      totalDetail: `${PLANNED_AUTOMATIONS} total across 5 departments`,
      defaultLatestName: 'Price check',
      defaultLatestFallbackTime: '2 min'
    },
    analytics: {
      description: `Sample metrics across all ${BUILT_ROLES_COUNT} Brightfold Solar roles (${ROLE_COUNTS.ai} AI agents and ${ROLE_COUNTS.automation} automations across 5 departments).`,
      caught7d: '5',
      caught14d: '9',
      caught7dBars: [0, 0, 1, 1, 1, 1, 1],
      caught14dBars: [1, 1, 2, 1, 2, 1, 1],
      avgStepValue: '6 s',
      avgStepDetail: 'Median rule-check latency',
      rightFirstTime7d: 94,
      rightFirstTime14d: 93,
      rightFirstTimeDelta7d: '2',
      rightFirstTimeDelta14d: '1',
      workByDeptDesc: 'Share of hand-offs across Sales, Operations, Finance, Marketing, and Customer care.',
      channelsSubtitle7d: 'Sample messages this week',
      channelsSubtitle14d: 'Sample messages over 14 days',
      channelsHeading: 'Channels',
      approvalOwnerLabel: 'You (owner)',
      deptShortLabels: {
        'Customer care': 'Care'
      }
    },
    brain: {
      ownerRulesHeading: 'Owner rules',
      clientIndexHeading: 'Homeowner index',
      clientNoun: 'homeowner'
    },
    team: {
      description:
        'One owner runs Brightfold Solar. Outside helpers can view their area, and only you can approve what goes out.',
      invitePlaceholder: 'Example: Permit coordinator',
      changeModalDesc: 'Choose a view-only scope. Only the owner can approve outgoing quotes or site visit plans.',
      inviteModalDesc: 'Helpers receive view-only access in this sample company. Approvals stay locked to the owner.',
      defaultHelperRole: 'Outside help',
      defaultHelperAccessFallback: 'View Sales only'
    },
    notes: {
      description: 'What needs your yes, and what the checks caught along the way.',
      deptIcons: {
        sales: 'PenLine',
        operations: 'CalendarCheck',
        finance: 'Receipt',
        marketing: 'Megaphone',
        'customer-care': 'MessageCircle'
      }
    },
    audit: {
      description: "Every step from Dana's 5 department runs plus live actions taken in this sample session. Newest first."
    },
    settings: {
      description: 'How Brightfold Solar runs, saved in your browser for this sample session, with locked safety rules.',
      languageOptions: ['English', 'Spanish'],
      safetyCheckTitle: 'Check every price',
      safetyCheckDesc: 'Against the price list'
    }
  }
}
