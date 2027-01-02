import { CLINIC_RUNS } from '@/content/clinic-runs'
import { countRoles, type AgentRun } from '@/lib/agent-run'

import { CLINIC_BRAIN } from './clinic-brain'

import type {
  ActivityItem,
  AutomationMeta,
  AvgStepTimeItem,
  BusyStripItem,
  ChatThread,
  DashboardDataset,
  DashboardSettings,
  IntegrationItem,
  KanbanColumnId,
  KanbanTask,
  KnowledgeSource,
  MessageChannelItem,
  NavGroup,
  NodeGroupFrame,
  NodeSubNode,
  NotificationItem,
  PromptRecord,
  RoleRecord,
  TaskRun,
  TeamMember
} from './types'

const RUNS: AgentRun[] = CLINIC_RUNS

const ROLE_COUNTS = countRoles(RUNS)
const BUILT_ROLES_COUNT = ROLE_COUNTS.ai + ROLE_COUNTS.automation
const PLANNED_TOTAL_ROLES = 20
const PLANNED_AI_AGENTS = 10
const PLANNED_AUTOMATIONS = 10

const DEPT_HUES: Record<string, string> = {
  intake: '#0f766e',
  scheduling: '#1d5f78',
  'billing-hmo': '#c85a32',
  'post-care': '#2f6f4e',
  inventory: '#4b5d63'
}

const DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const

/** One sample week across all 5 clinic departments (235 hand-offs total). */
const WEEK_BY_DEPT: Record<string, number[]> = {
  intake: [6, 3, 14, 15, 13, 16, 14],
  scheduling: [4, 2, 10, 11, 9, 12, 10],
  'billing-hmo': [2, 0, 7, 8, 6, 9, 7],
  'post-care': [2, 1, 6, 7, 6, 8, 6],
  inventory: [1, 0, 3, 4, 3, 5, 5]
}

const LAST_WEEK_SERIES = [13, 7, 36, 40, 34, 44, 38]

const sum = (values: number[]) => values.reduce((acc, value) => acc + value, 0)

const PER_DAY = DAYS.map((_, index) => sum(RUNS.map(run => WEEK_BY_DEPT[run.slug]?.[index] ?? 0)))
const WEEK_TOTAL = sum(PER_DAY)
const LAST_WEEK_TOTAL = sum(LAST_WEEK_SERIES)

const ROLE_SCORES: Record<string, number> = {
  'Intake lead': 96,
  'Policy research': 97,
  'Triage writer': 86,
  'Clinical guard': 99,
  'Privacy check': 98,
  'Slot & turnover check': 99,
  'Prep & safety check': 98,
  'Booking writer': 95,
  'Fee & VAT check': 99,
  'HMO LOA check': 99,
  'QBO preview sync': 98,
  'Billing writer': 94,
  'Check-in scheduler': 99,
  'Aftercare writer': 96,
  'Recall date rule': 99,
  'Feedback analyst': 95,
  'Par level check': 99,
  'Expiry & quarantine check': 99,
  'Reorder writer': 94,
  'Inventory checker': 97
}

function buildRoles(): RoleRecord[] {
  return RUNS.flatMap(run => {
    const workingPlaces = run.places.filter(place => place.kind === 'ai' || place.kind === 'automation')
    const deptTotal = sum(WEEK_BY_DEPT[run.slug] ?? [])

    return workingPlaces.map((place, index) => ({
      id: `${run.slug}-${place.id}`,
      name: place.name,
      does: place.does,
      kind: place.kind === 'ai' ? 'ai' : 'automation',
      icon: place.icon,
      deptSlug: run.slug,
      deptName: run.department,
      score: ROLE_SCORES[place.name] ?? 95,
      weeklyWork: Math.floor(deptTotal / workingPlaces.length) + (index < deptTotal % workingPlaces.length ? 1 : 0),
      run
    }))
  })
}

const ROLES: RoleRecord[] = buildRoles()
const AI_AGENTS: RoleRecord[] = ROLES.filter(role => role.kind === 'ai')
const AUTOMATIONS: RoleRecord[] = ROLES.filter(role => role.kind === 'automation')

const TOP_ROLE_NAMES = [
  'Clinical guard',
  'HMO LOA check',
  'Slot & turnover check',
  'Expiry & quarantine check',
  'Triage writer'
]

const TOP_ROLES: RoleRecord[] = TOP_ROLE_NAMES.map(name => ROLES.find(role => role.name === name)).filter(
  (role): role is RoleRecord => Boolean(role)
)

const INTAKE_RUN = RUNS.find(run => run.slug === 'intake') ?? RUNS[0]
const SCHEDULING_RUN = RUNS.find(run => run.slug === 'scheduling') ?? RUNS[0]
const BILLING_RUN = RUNS.find(run => run.slug === 'billing-hmo') ?? RUNS[0]
const POST_CARE_RUN = RUNS.find(run => run.slug === 'post-care') ?? RUNS[0]
const INVENTORY_RUN = RUNS.find(run => run.slug === 'inventory') ?? RUNS[0]

/** Secondary sample run for Patient Intake & Triage: Andrea Velasco clean inquiry. */
const INTAKE_ANDREA_RUN: AgentRun = {
  ...INTAKE_RUN,
  title: 'Whitening & prophylaxis inquiry for Andrea Velasco',
  approve: 'Approve triage reply',
  mustSendBack: false,
  request: {
    name: 'Andrea Velasco',
    message: 'Hi Kalinaw Clinic, how much is oral prophylaxis and in-office whitening? Do you have slots next week?'
  },
  steps: [
    {
      from: 'patient',
      to: 'intake-lead',
      title: 'Andrea sends cosmetic & cleaning inquiry',
      detail: 'Logs WhatsApp message from Andrea Velasco (+63 917 000 0104) asking about prophylaxis and whitening fees.',
      status: 'done',
      at: 0
    },
    {
      from: 'intake-lead',
      to: 'policy-research',
      title: 'Intake lead scopes rate card lookup',
      detail: 'Requests verified fees for prophylaxis, whitening, and consultation + OPG plus privacy consent wording.',
      status: 'done',
      at: 11
    },
    {
      from: 'policy-research',
      to: 'triage-writer',
      title: 'Policy research returns clinic fees',
      detail: 'Confirms ₱2,500 prophylaxis (VAT-exempt), ₱10,000 whitening (+12% VAT = ₱11,200), and ₱1,500 consult + OPG.',
      status: 'done',
      at: 21
    },
    {
      from: 'triage-writer',
      to: 'clinical-guard',
      title: 'Triage writer submits clean draft 1',
      detail: 'Quotes approved fees accurately with zero clinical diagnoses or outcome guarantees.',
      status: 'done',
      at: 38
    },
    {
      from: 'clinical-guard',
      to: 'privacy-check',
      title: 'Clinical guard passes on first try',
      detail: 'All fee figures match the clinic rate card and no prescription or diagnostic wording appears.',
      status: 'done',
      at: 39,
      checks: [
        { label: 'Approved rate card pricing matched', ok: true },
        { label: 'No diagnosis, Rx, or guarantee claims', ok: true }
      ]
    },
    {
      from: 'privacy-check',
      to: 'doctor',
      title: 'Dr. Bianca Santos approval requested',
      detail: 'RA 10173 consent notice verified and ready for Medical Director review.',
      status: 'waiting',
      at: 48,
      checks: [{ label: 'RA 10173 Data Privacy consent notice included', ok: true }]
    },
    {
      from: 'doctor',
      to: 'whatsapp',
      title: 'Approved reply saved in WhatsApp drafts',
      detail: 'Draft saved for +63 917 000 0104 with Airtable inquiry row logged.',
      status: 'done'
    }
  ],
  reply: {
    subject: 'Oral prophylaxis & whitening fees for Andrea Velasco',
    body: 'Hi Andrea, oral prophylaxis is ₱2,500 (VAT-exempt), consultation + OPG X-ray is ₱1,500 (VAT-exempt), and in-office whitening is ₱10,000 plus 12% VAT (₱11,200). Reply with your preferred day under our RA 10173 privacy notice so we can hold a chair with Dr. Rafael Cruz.'
  }
}

/** Secondary sample run for Appointment & Recall: Andrea Velasco whitening slot. */
const SCHED_ANDREA_RUN: AgentRun = {
  ...SCHEDULING_RUN,
  title: 'Chair 1 whitening slot for Andrea Velasco',
  approve: 'Approve Chair 1 booking',
  request: {
    name: 'Andrea Velasco',
    message: 'Could I book Chair 1 on Friday afternoon for oral prophylaxis and whitening assessment?'
  },
  steps: [
    {
      from: 'request',
      to: 'slot-check',
      title: 'Friday booking request received',
      detail: 'Logs Andrea Velasco (+63 917 000 0104) requesting Chair 1 on Friday afternoon.',
      status: 'done',
      at: 0
    },
    {
      from: 'slot-check',
      to: 'prep-check',
      title: 'Chair 1 open Fri 2:00-3:15 PM',
      detail: 'Confirms 15 min sterilization turnover clear after 12:30-1:45 PM block with Dr. Rafael Cruz.',
      status: 'done',
      at: 2,
      checks: [{ label: '15 min sterilization turnover clear', ok: true }]
    },
    {
      from: 'prep-check',
      to: 'booking-writer',
      title: 'Prep checklist assigned to Nurse Bea Mendoza',
      detail: 'Queues whitening shade guide, cheek retractors, and consent tablet.',
      status: 'done',
      at: 3
    },
    {
      from: 'booking-writer',
      to: 'doctor',
      title: 'Dr. Bianca Santos approval requested',
      detail: 'Drafted confirmation matches Fri 2:00-3:15 PM, Chair 1.',
      status: 'waiting',
      at: 19,
      checks: [{ label: 'Confirmation matches Chair 1 Fri 2:00-3:15 PM', ok: true }]
    },
    {
      from: 'doctor',
      to: 'calendar-wa',
      title: 'Calendar hold and WhatsApp reminder staged',
      detail: 'Booked Fri 2:00-3:15 PM hold in Google Calendar and saved WhatsApp reminder draft.',
      status: 'done'
    }
  ],
  reply: {
    subject: 'Appointment confirmation: Fri 2:00-3:15 PM (Chair 1)',
    body: 'Hi Andrea, Chair 1 is reserved for Friday 2:00-3:15 PM with Dr. Rafael Cruz. Nurse Bea Mendoza will prepare the room after a 15 min sterilization turnover.'
  }
}

/** Secondary sample run for Billing & HMO: Paolo Enriquez clean prophylaxis invoice. */
const BILL_PAOLO_RUN: AgentRun = {
  ...BILLING_RUN,
  title: 'Oral prophylaxis receipt for Paolo Enriquez',
  approve: 'Approve receipt draft',
  request: {
    name: 'Paolo Enriquez',
    message: 'Completed visit: Oral prophylaxis (₱2,500 VAT-exempt). Self-pay, no HMO LOA.'
  },
  steps: [
    {
      from: 'visit',
      to: 'fee-check',
      title: 'Visit line item captured',
      detail: 'Reads oral prophylaxis (₱2,500) for Paolo Enriquez (paolo@example.com).',
      status: 'done',
      at: 0
    },
    {
      from: 'fee-check',
      to: 'hmo-check',
      title: 'VAT-exempt preventive treatment verified',
      detail: 'Oral prophylaxis is VAT-exempt: ₱2,500 gross total, ₱0 VAT.',
      status: 'done',
      at: 2,
      checks: [{ label: 'Prophylaxis (₱2,500) marked VAT-exempt', ok: true }]
    },
    {
      from: 'hmo-check',
      to: 'qbo-sync',
      title: 'No HMO LOA attached (self-pay)',
      detail: 'Patient net balance equals ₱2,500 full amount.',
      status: 'done',
      at: 3
    },
    {
      from: 'qbo-sync',
      to: 'billing-writer',
      title: 'Read-only QBO preview balanced',
      detail: '₱2,500 gross equals ₱2,500 patient balance. QuickBooks Online remains read-only.',
      status: 'done',
      at: 4
    },
    {
      from: 'billing-writer',
      to: 'doctor',
      title: 'Dr. Bianca Santos approval requested',
      detail: 'Receipt draft verified against rate card.',
      status: 'waiting',
      at: 22,
      checks: [{ label: 'Total matches ₱2,500 rate card fee', ok: true }]
    },
    {
      from: 'doctor',
      to: 'gmail-qbo',
      title: 'Receipt saved in Gmail drafts',
      detail: 'Saved receipt draft for paolo@example.com and updated Google Sheets log.',
      status: 'done'
    }
  ],
  reply: {
    subject: 'Visit receipt for Paolo Enriquez (₱2,500)',
    body: 'Hi Paolo, thank you for visiting Kalinaw Dental & Aesthetics. Oral prophylaxis (VAT-exempt): ₱2,500. Patient balance: ₱2,500.'
  }
}

/** Secondary sample run for Post-Visit Care: Tricia Lim whitening aftercare. */
const CARE_TRICIA_RUN: AgentRun = {
  ...POST_CARE_RUN,
  title: 'Whitening aftercare check-in for Tricia Lim',
  approve: 'Approve aftercare note',
  request: {
    name: 'Tricia Lim',
    message: 'Loving the brightness! Zero sensitivity so far. Will avoid coffee for 48 hours. 5/5!'
  },
  steps: [
    {
      from: 'discharge',
      to: 'checkin-schedule',
      title: '24-hour whitening check-in received',
      detail: 'Captures reply from Tricia Lim (+63 917 000 0105) with no discomfort reported.',
      status: 'done',
      at: 0
    },
    {
      from: 'checkin-schedule',
      to: 'aftercare-writer',
      title: 'Follow-up timer marked complete',
      detail: 'Queues routine shade-check message at day 7.',
      status: 'done',
      at: 2
    },
    {
      from: 'aftercare-writer',
      to: 'recall-rule',
      title: 'White-diet reminder drafted',
      detail: 'Reinforces 48-hour stain-free food guide and gentle brushing.',
      status: 'done',
      at: 18
    },
    {
      from: 'recall-rule',
      to: 'feedback-analyst',
      title: 'Six-month recall set for 2027-06-21',
      detail: 'Logs preventive checkup recall date to keep enamel healthy.',
      status: 'done',
      at: 19
    },
    {
      from: 'feedback-analyst',
      to: 'doctor',
      title: 'Dr. Bianca Santos approval requested',
      detail: 'Zero red flags, CSAT 5/5 logged.',
      status: 'waiting',
      at: 32,
      checks: [{ label: 'Red-flag screen clear & CSAT 5/5 logged', ok: true }]
    },
    {
      from: 'doctor',
      to: 'whatsapp-care',
      title: 'Care note saved and recall logged',
      detail: 'Saved draft for +63 917 000 0105 and logged 2027-06-21 recall in Airtable.',
      status: 'done'
    }
  ],
  reply: {
    subject: 'Whitening care reminder & 2027-06-21 recall',
    body: 'Hi Tricia, thank you for the 5/5 rating! Keep avoiding dark coffee, tea, and red sauces through tomorrow evening. Your next preventive recall is noted for 2027-06-21.'
  }
}

/** Secondary sample run for Inventory & Expiry: mid-week sterilization pouch check. */
const INV_SPOTCHECK_RUN: AgentRun = {
  ...INVENTORY_RUN,
  title: 'Sterilization consumables mid-week check',
  approve: 'Approve stock report',
  request: {
    name: 'Nurse Bea Mendoza',
    message: 'Mid-week spot check confirming autoclave pouches and Composite A2 levels in Chair 1 and Chair 2.'
  },
  steps: [
    {
      from: 'stock-scan',
      to: 'par-check',
      title: 'Spot-check sheet loaded',
      detail: 'Reads sterilization consumables and Composite A2 syringe count.',
      status: 'done',
      at: 0
    },
    {
      from: 'par-check',
      to: 'expiry-check',
      title: 'All checked items above par',
      detail: 'Composite A2 stands at 14/10 (OK). Zero reorder required this mid-week scan.',
      status: 'done',
      at: 2
    },
    {
      from: 'expiry-check',
      to: 'reorder-writer',
      title: 'No new quarantine flags triggered',
      detail: 'All checked pouches expire beyond 180 days. Previous Lidocaine lot remains quarantined.',
      status: 'done',
      at: 3,
      checks: [{ label: 'Composite A2 (14/10) and pouches clear expiry check', ok: true }]
    },
    {
      from: 'reorder-writer',
      to: 'inventory-checker',
      title: 'Zero-PO status memo drafted',
      detail: 'Notes ₱0 new purchase order needed for spot-checked items.',
      status: 'done',
      at: 16
    },
    {
      from: 'inventory-checker',
      to: 'doctor',
      title: 'Dr. Bianca Santos approval requested',
      detail: 'Count matches Google Sheets par table.',
      status: 'waiting',
      at: 26,
      checks: [{ label: 'Stock counts verified against par table', ok: true }]
    },
    {
      from: 'doctor',
      to: 'slack-gmail',
      title: 'Spot-check summary posted to Slack',
      detail: 'Logged clean mid-week status for Nurse Bea Mendoza.',
      status: 'done'
    }
  ],
  reply: {
    subject: 'Mid-week sterilization & Composite A2 spot check: OK',
    body: 'Composite A2 is at 14/10 (OK) and all checked autoclave pouches expire beyond 180 days. No mid-week PO needed.'
  }
}

const SUB_NODES_BY_DEPT: Record<string, Record<string, NodeSubNode[]>> = {
  intake: {
    'intake-lead': [
      { id: 'in-l-model', label: 'Free model', detail: 'Scopes triage checks', kind: 'model', icon: 'cpu' },
      { id: 'in-l-rule', label: 'Plan only', detail: 'No patient reply yet', kind: 'rule', icon: 'shield' }
    ],
    'policy-research': [
      { id: 'in-r-model', label: 'Free model', detail: 'Reads fees & consent', kind: 'model', icon: 'cpu' },
      { id: 'in-r-sheet', label: 'BGC rate card', detail: 'Preventive & aesthetic', kind: 'tool', icon: 'sheet' }
    ],
    'triage-writer': [
      { id: 'in-w-model', label: 'Free model', detail: 'Drafts WhatsApp reply', kind: 'model', icon: 'cpu' },
      { id: 'in-w-sheet', label: 'Approved fees', detail: 'Verified rate card', kind: 'tool', icon: 'sheet' },
      { id: 'in-w-rule', label: 'No Rx advice', detail: 'Defer to dentist exam', kind: 'rule', icon: 'shield' }
    ],
    'privacy-check': [
      { id: 'in-p-model', label: 'Free model', detail: 'Checks consent notice', kind: 'model', icon: 'cpu' },
      { id: 'in-p-doc', label: 'Brain: RA 10173', detail: 'Owner Rule 3 privacy', kind: 'memory', icon: 'file' },
      { id: 'in-p-rule', label: 'Doctor gate', detail: 'Pauses for sign-off', kind: 'rule', icon: 'shield' }
    ]
  },
  scheduling: {
    'booking-writer': [
      { id: 'sc-w-model', label: 'Free model', detail: 'Drafts slot confirmation', kind: 'model', icon: 'cpu' },
      { id: 'sc-w-sheet', label: 'Chair calendar', detail: '15 min buffer rule', kind: 'tool', icon: 'sheet' },
      { id: 'sc-w-mem', label: 'Brain: Chair rule', detail: 'Owner Rule 2 & Index', kind: 'memory', icon: 'book' },
      { id: 'sc-w-rule', label: 'Exact times', detail: 'No auto-booking live', kind: 'rule', icon: 'shield' }
    ]
  },
  'billing-hmo': {
    'billing-writer': [
      { id: 'bh-w-model', label: 'Free model', detail: 'Writes itemized bill', kind: 'model', icon: 'cpu' },
      { id: 'bh-w-sheet', label: 'HMO LOA table', detail: 'Cap & VAT check', kind: 'tool', icon: 'sheet' },
      { id: 'bh-w-mem', label: 'Brain: LOA memory', detail: 'PRC ref & QBO lock', kind: 'memory', icon: 'book' },
      { id: 'bh-w-rule', label: 'QBO read-only', detail: 'Never alters ledger', kind: 'rule', icon: 'shield' }
    ]
  },
  'post-care': {
    'aftercare-writer': [
      { id: 'pc-w-model', label: 'Free model', detail: 'Drafts care guidance', kind: 'model', icon: 'cpu' },
      { id: 'pc-w-doc', label: 'Brain: Aftercare', detail: '>6/10 pain escalation', kind: 'memory', icon: 'book' }
    ],
    'feedback-analyst': [
      { id: 'pc-f-model', label: 'Free model', detail: 'Screens red flags', kind: 'model', icon: 'cpu' },
      { id: 'pc-f-sheet', label: 'CSAT tracker', detail: 'Logs score & recall', kind: 'tool', icon: 'sheet' }
    ]
  },
  inventory: {
    'reorder-writer': [
      { id: 'iv-w-model', label: 'Free model', detail: 'Drafts supplier PO', kind: 'model', icon: 'cpu' },
      { id: 'iv-w-sheet', label: 'Stock sheet', detail: 'Par levels & unit costs', kind: 'tool', icon: 'sheet' },
      { id: 'iv-w-mem', label: 'Brain: FEFO rule', detail: 'Owner Rule 4 expiry', kind: 'memory', icon: 'file' }
    ],
    'inventory-checker': [
      { id: 'iv-c-model', label: 'Free model', detail: 'Verifies PO math', kind: 'model', icon: 'cpu' },
      { id: 'iv-c-rule', label: 'Doctor gate', detail: 'No auto-ordering', kind: 'rule', icon: 'shield' }
    ]
  }
}

const GROUP_FRAMES_BY_DEPT: Record<string, NodeGroupFrame[]> = {
  intake: [
    {
      id: 'in-swarm',
      title: '1. Intake Agent Swarm',
      subtitle: 'Scopes inquiry, reads approved fees, and drafts the WhatsApp reply',
      placeIds: ['patient', 'intake-lead', 'policy-research', 'triage-writer'],
      tone: 'swarm'
    },
    {
      id: 'in-checks',
      title: '2. Clinical Guard & Privacy',
      subtitle: 'Blocks diagnoses, Rx, guarantees & bad prices; verifies RA 10173',
      placeIds: ['clinical-guard', 'privacy-check'],
      tone: 'checks'
    },
    {
      id: 'in-approval',
      title: '3. Doctor Approval & Save',
      subtitle: 'Pauses at Dr. Bianca Santos before WhatsApp draft save',
      placeIds: ['doctor', 'whatsapp'],
      tone: 'approval'
    }
  ],
  scheduling: [
    {
      id: 'sc-checks',
      title: '1. Fixed Slot & Turnover Checks',
      subtitle: 'Verifies Chair 1-2 window and 15 min sterilization buffer',
      placeIds: ['request', 'slot-check', 'prep-check'],
      tone: 'checks'
    },
    {
      id: 'sc-ai',
      title: '2. AI Booking Writer',
      subtitle: 'Drafts confirmation with exact chair time and prep reminder',
      placeIds: ['booking-writer'],
      tone: 'swarm'
    },
    {
      id: 'sc-approval',
      title: '3. Doctor Approval & Hold',
      subtitle: 'Pauses before Google Calendar hold & WhatsApp reminder',
      placeIds: ['doctor', 'calendar-wa'],
      tone: 'approval'
    }
  ],
  'billing-hmo': [
    {
      id: 'bh-checks',
      title: '1. VAT, HMO LOA & QBO Preview',
      subtitle: 'Splits VAT-exempt vs 12% VAT and checks applicable HMO coverage',
      placeIds: ['visit', 'fee-check', 'hmo-check', 'qbo-sync'],
      tone: 'checks'
    },
    {
      id: 'bh-ai',
      title: '2. AI Billing Writer',
      subtitle: 'Turns verified line items into a clear patient statement',
      placeIds: ['billing-writer'],
      tone: 'swarm'
    },
    {
      id: 'bh-approval',
      title: '3. Doctor Approval & Save',
      subtitle: 'Pauses before Gmail draft & Google Sheets HMO log',
      placeIds: ['doctor', 'gmail-qbo'],
      tone: 'approval'
    }
  ],
  'post-care': [
    {
      id: 'pc-flow',
      title: '1. Check-in, Tips & Recall',
      subtitle: 'Schedules 24h & 7d follow-up, drafts tips, sets 6-month recall',
      placeIds: ['discharge', 'checkin-schedule', 'aftercare-writer', 'recall-rule'],
      tone: 'swarm'
    },
    {
      id: 'pc-check',
      title: '2. Red-Flag & CSAT Check',
      subtitle: 'Screens pain >6/10 & urgent flags; logs patient CSAT score',
      placeIds: ['feedback-analyst'],
      tone: 'checks'
    },
    {
      id: 'pc-approval',
      title: '3. Doctor Approval & Save',
      subtitle: 'Pauses before WhatsApp care draft & Airtable recall',
      placeIds: ['doctor', 'whatsapp-care'],
      tone: 'approval'
    }
  ],
  inventory: [
    {
      id: 'iv-checks',
      title: '1. Fixed Par & Expiry Rules',
      subtitle: 'Checks par levels, computes draft PO totals, and flags FEFO lots',
      placeIds: ['stock-scan', 'par-check', 'expiry-check'],
      tone: 'checks'
    },
    {
      id: 'iv-ai',
      title: '2. AI PO Draft & Verify',
      subtitle: 'Prepares vendor PO or spot-check summary and verifies unit counts',
      placeIds: ['reorder-writer', 'inventory-checker'],
      tone: 'swarm'
    },
    {
      id: 'iv-approval',
      title: '3. Doctor Approval & Alert',
      subtitle: 'Pauses before Gmail PO draft & Slack Nurse alert',
      placeIds: ['doctor', 'slack-gmail'],
      tone: 'approval'
    }
  ]
}

const TASK_RUNS: TaskRun[] = [
  {
    id: 'intake-camille',
    deptSlug: 'intake',
    title: 'Molar sensitivity & veneer triage for Camille',
    customer: 'Camille Reyes',
    summary: 'Clinical guard blocks diagnosis, 500mg amoxicillin, guarantee & ₱15,000 typo; Draft 2 passes with RA 10173.',
    status: 'waiting',
    isPrimary: true,
    badgeLabel: 'Needs you',
    startedLabel: '2 min ago',
    run: INTAKE_RUN,
    subNodes: SUB_NODES_BY_DEPT.intake,
    groupFrames: GROUP_FRAMES_BY_DEPT.intake,
    notes: 'Hero send-back loop backed by intake.json.'
  },
  {
    id: 'intake-andrea',
    deptSlug: 'intake',
    title: 'Whitening & prophylaxis inquiry for Andrea',
    customer: 'Andrea Velasco',
    summary: 'Clean fee quote (₱2,500 prophylaxis, ₱10,000 whitening + 12% VAT). Passed draft 1.',
    status: 'approved',
    isPrimary: false,
    badgeLabel: 'Approved',
    startedLabel: 'Today 09:10',
    run: INTAKE_ANDREA_RUN,
    subNodes: SUB_NODES_BY_DEPT.intake,
    groupFrames: GROUP_FRAMES_BY_DEPT.intake
  },
  {
    id: 'sched-miguel',
    deptSlug: 'scheduling',
    title: 'Chair 2 Thu 10:00-11:00 AM for Miguel',
    customer: 'Miguel Soriano',
    summary: '15 min sterilization turnover cleared after 08:30-09:45 AM block with Dr. Rafael Cruz.',
    status: 'waiting',
    isPrimary: true,
    badgeLabel: 'Needs you',
    startedLabel: '14 min ago',
    run: SCHEDULING_RUN,
    subNodes: SUB_NODES_BY_DEPT.scheduling,
    groupFrames: GROUP_FRAMES_BY_DEPT.scheduling
  },
  {
    id: 'sched-andrea',
    deptSlug: 'scheduling',
    title: 'Chair 1 Fri 2:00-3:15 PM for Andrea',
    customer: 'Andrea Velasco',
    summary: 'Whitening consultation slot cleared with 15 min buffer. Approved.',
    status: 'approved',
    isPrimary: false,
    badgeLabel: 'Approved',
    startedLabel: 'Today 09:40',
    run: SCHED_ANDREA_RUN,
    subNodes: SUB_NODES_BY_DEPT.scheduling,
    groupFrames: GROUP_FRAMES_BY_DEPT.scheduling
  },
  {
    id: 'bill-camille',
    deptSlug: 'billing-hmo',
    title: 'Maxicare LOA & ₱15,200 statement for Camille',
    customer: 'Camille Reyes',
    summary: 'LOA-MAX-2026-0914 covers ₱4,000 (₱1,000 left). Net balance ₱11,200; QBO read-only.',
    status: 'waiting',
    isPrimary: true,
    badgeLabel: 'Needs you',
    startedLabel: '21 min ago',
    run: BILLING_RUN,
    subNodes: SUB_NODES_BY_DEPT['billing-hmo'],
    groupFrames: GROUP_FRAMES_BY_DEPT['billing-hmo']
  },
  {
    id: 'bill-paolo',
    deptSlug: 'billing-hmo',
    title: 'Oral prophylaxis receipt (₱2,500) for Paolo',
    customer: 'Paolo Enriquez',
    summary: 'VAT-exempt preventive treatment, self-pay. Receipt approved.',
    status: 'done',
    isPrimary: false,
    badgeLabel: 'Saved',
    startedLabel: 'Today 10:15',
    run: BILL_PAOLO_RUN,
    subNodes: SUB_NODES_BY_DEPT['billing-hmo'],
    groupFrames: GROUP_FRAMES_BY_DEPT['billing-hmo']
  },
  {
    id: 'care-paolo',
    deptSlug: 'post-care',
    title: 'Cold sensitivity check-in & recall for Paolo',
    customer: 'Paolo Enriquez',
    summary: 'Routine mild cold sensitivity, zero red flags, recall 2027-06-21, CSAT 5/5.',
    status: 'waiting',
    isPrimary: true,
    badgeLabel: 'Needs you',
    startedLabel: '28 min ago',
    run: POST_CARE_RUN,
    subNodes: SUB_NODES_BY_DEPT['post-care'],
    groupFrames: GROUP_FRAMES_BY_DEPT['post-care']
  },
  {
    id: 'care-tricia',
    deptSlug: 'post-care',
    title: 'Whitening aftercare note for Tricia',
    customer: 'Tricia Lim',
    summary: 'Zero sensitivity, white-diet reminder queued, recall 2027-06-21, CSAT 5/5.',
    status: 'approved',
    isPrimary: false,
    badgeLabel: 'Approved',
    startedLabel: 'Today 10:45',
    run: CARE_TRICIA_RUN,
    subNodes: SUB_NODES_BY_DEPT['post-care'],
    groupFrames: GROUP_FRAMES_BY_DEPT['post-care']
  },
  {
    id: 'inv-bea',
    deptSlug: 'inventory',
    title: 'Weekly PO (₱29,350) & expiry quarantine',
    customer: 'Nurse Bea Mendoza',
    summary: 'Lidocaine LID-2025-11 24d QUARANTINE, Whitening Gel WHT-2026-02 47d USE_FIRST, Composite A2 14/10 OK.',
    status: 'waiting',
    isPrimary: true,
    badgeLabel: 'Needs you',
    startedLabel: '36 min ago',
    run: INVENTORY_RUN,
    subNodes: SUB_NODES_BY_DEPT.inventory,
    groupFrames: GROUP_FRAMES_BY_DEPT.inventory
  },
  {
    id: 'inv-spotcheck',
    deptSlug: 'inventory',
    title: 'Mid-week autoclave & Composite A2 check',
    customer: 'Nurse Bea Mendoza',
    summary: 'All checked items above par with >180d expiry. Zero new PO.',
    status: 'done',
    isPrimary: false,
    badgeLabel: 'Checked',
    startedLabel: 'Today 11:05',
    run: INV_SPOTCHECK_RUN,
    subNodes: SUB_NODES_BY_DEPT.inventory,
    groupFrames: GROUP_FRAMES_BY_DEPT.inventory
  }
]

const APPROVAL_TASK_IDS = ['intake-camille', 'sched-miguel', 'bill-camille', 'care-paolo', 'inv-bea'] as const

const INITIAL_APPROVED_IDS = ['intake-andrea', 'sched-andrea', 'bill-paolo', 'care-tricia', 'inv-spotcheck'] as const

const INITIAL_SETTINGS: DashboardSettings = {
  companyName: 'Kalinaw Dental & Aesthetics',
  language: 'English (PH)',
  workingDays: 'Monday to Saturday (PHT)',
  slackAlerts: true,
  emailSummary: false,
  quietHours: true,
  paidModels: false,
  creativity: 0.15,
  retryOnce: true,
  maxSendBacks: '2 times, then ask Dr. Santos',
  waitDays: '2 business days'
}

const INITIAL_CHAT_THREADS: ChatThread[] = [
  {
    id: 'chat-camille',
    customer: 'Camille Reyes',
    preview: 'Lower-right molar cold sensitivity & 500mg amoxicillin?',
    time: '2m',
    statusLabel: 'Needs you',
    statusTone: 'w',
    deptSlug: 'intake',
    canvasId: 'intake-camille',
    channel: 'WhatsApp',
    handledBy: 'Triage writer',
    avatarColor: '#c6ece5',
    linkedApprovalId: 'intake-camille',
    messages: [
      {
        sender: 'Camille',
        text: 'My lower-right molar is sensitive to cold drinks. Should I start taking 500mg amoxicillin tonight? Also, how much are porcelain veneers per tooth?',
        fromCustomer: true
      },
      {
        sender: 'Triage writer',
        text: 'Clinical guard sent draft 1 back (removed diagnosis, 500mg amoxicillin, guarantee, and fixed ₱15,000 typo to ₱18,500/tooth + ₱1,500 consult + OPG). Draft 2 includes RA 10173 consent and waits for Dr. Bianca Santos.',
        fromCustomer: false
      }
    ]
  },
  {
    id: 'chat-miguel',
    customer: 'Miguel Soriano',
    preview: 'Can I book consult + OPG Thursday 10:00 AM?',
    time: '14m',
    statusLabel: 'Needs you',
    statusTone: 'w',
    deptSlug: 'scheduling',
    canvasId: 'sched-miguel',
    channel: 'WhatsApp',
    handledBy: 'Booking writer',
    avatarColor: '#d3e5f7',
    linkedApprovalId: 'sched-miguel',
    messages: [
      {
        sender: 'Miguel',
        text: 'Hi Kalinaw Clinic, can I book a comprehensive consult with OPG X-ray and oral prophylaxis on Thursday morning around 10:00 AM?',
        fromCustomer: true
      },
      {
        sender: 'Booking writer',
        text: 'Chair 2 is open Thu 10:00-11:00 AM with a 15 min sterilization turnover after the 08:30-09:45 AM block. Waiting for Dr. Bianca Santos to approve.',
        fromCustomer: false
      }
    ]
  },
  {
    id: 'chat-camille-bill',
    customer: 'Camille Reyes',
    preview: 'Apply Maxicare LOA-MAX-2026-0914 to today’s bill.',
    time: '21m',
    statusLabel: 'Needs you',
    statusTone: 'k',
    deptSlug: 'billing-hmo',
    canvasId: 'bill-camille',
    channel: 'Gmail',
    handledBy: 'Billing writer',
    avatarColor: '#fceee8',
    linkedApprovalId: 'bill-camille',
    messages: [
      {
        sender: 'Camille',
        text: 'Hi team, please share the itemized statement with my Maxicare LOA-MAX-2026-0914 applied.',
        fromCustomer: true
      },
      {
        sender: 'Billing writer',
        text: 'Gross ₱15,200 (₱4,000 VAT-exempt + ₱10,000 whitening + ₱1,200 12% VAT). LOA covers ₱4,000 (₱1,000 annual cap left). Patient balance ₱11,200 ready for sign-off.',
        fromCustomer: false
      }
    ]
  },
  {
    id: 'chat-paolo',
    customer: 'Paolo Enriquez',
    preview: 'Mild cold sensitivity after cleaning, 5/5 care!',
    time: '28m',
    statusLabel: 'Needs you',
    statusTone: 'k',
    deptSlug: 'post-care',
    canvasId: 'care-paolo',
    channel: 'WhatsApp',
    handledBy: 'Aftercare writer',
    avatarColor: '#d7f0dc',
    linkedApprovalId: 'care-paolo',
    messages: [
      {
        sender: 'Paolo',
        text: 'Thanks team, the cleaning went smoothly! Mild cold sensitivity today, no pain or swelling. Dr. Cruz and Nurse Bea were great, 5/5.',
        fromCustomer: true
      },
      {
        sender: 'Aftercare writer',
        text: 'Marked routine (no red flags), CSAT 5/5 logged, and next recall set for 2027-06-21. Care note awaits Dr. Bianca Santos.',
        fromCustomer: false
      }
    ]
  },
  {
    id: 'chat-bea',
    customer: 'Nurse Bea Mendoza',
    preview: 'Lidocaine lot expiring in 24 days flagged.',
    time: '36m',
    statusLabel: 'Needs you',
    statusTone: 'w',
    deptSlug: 'inventory',
    canvasId: 'inv-bea',
    channel: 'Slack',
    handledBy: 'Reorder writer',
    avatarColor: '#e2e8ec',
    linkedApprovalId: 'inv-bea',
    messages: [
      {
        sender: 'Nurse Bea',
        text: 'Uploaded the weekly BGC supply scan. Can we check Lidocaine, Whitening Gel, Composite A2, and Sutures 3-0?',
        fromCustomer: true
      },
      {
        sender: 'Reorder writer',
        text: 'Draft PO totals ₱29,350. Lidocaine (exp 2027-01-14, 24d) flagged QUARANTINE and Whitening Gel (exp 2027-02-06, 47d) flagged USE_FIRST.',
        fromCustomer: false
      }
    ]
  }
]

const KANBAN_COLUMNS: { id: KanbanColumnId; label: string }[] = [
  { id: 'q', label: 'Queued' },
  { id: 'w', label: 'Working' },
  { id: 'r', label: 'Being checked' },
  { id: 'n', label: 'Needs you' },
  { id: 'd', label: 'Done' }
]

const INITIAL_KANBAN_TASKS: KanbanTask[] = [
  {
    id: 'kdc-q1',
    column: 'q',
    title: 'Send 24-hour reminder batch for Friday chairs',
    roleName: 'Booking writer',
    deptSlug: 'scheduling',
    canvasId: 'sched-andrea',
    meta: 'Starts 2:00 PM'
  },
  {
    id: 'kdc-q2',
    column: 'q',
    title: 'Refresh Maxicare LOA tracker sheet for December',
    roleName: 'HMO LOA check',
    deptSlug: 'billing-hmo',
    canvasId: 'bill-paolo',
    meta: 'Starts 3:30 PM'
  },
  {
    id: 'kdc-q3',
    column: 'q',
    title: 'Queue 6-month recall list for June 2027',
    roleName: 'Recall date rule',
    deptSlug: 'post-care',
    canvasId: 'care-tricia',
    meta: 'Starts 4:15 PM'
  },
  {
    id: 'kdc-w1',
    column: 'w',
    title: 'Reconcile December porcelain veneer fee sheet',
    roleName: 'Policy research',
    deptSlug: 'intake',
    canvasId: 'intake-andrea',
    meta: '75%',
    progress: 75
  },
  {
    id: 'kdc-w2',
    column: 'w',
    title: 'Compare vendor lead times for Q1 restock',
    roleName: 'Inventory checker',
    deptSlug: 'inventory',
    canvasId: 'inv-spotcheck',
    meta: '84%',
    progress: 84
  },
  {
    id: 'kdc-r1',
    column: 'r',
    title: 'Audit RA 10173 notice across intake templates',
    roleName: 'Privacy check',
    deptSlug: 'intake',
    canvasId: 'intake-andrea',
    meta: '12 min ago'
  },
  {
    id: 'kdc-r2',
    column: 'r',
    title: 'Verify Saturday Chair 1 sterilization gaps',
    roleName: 'Slot & turnover check',
    deptSlug: 'scheduling',
    canvasId: 'sched-andrea',
    meta: '18 min ago'
  },
  {
    id: 'kdc-n1',
    column: 'n',
    title: 'Camille triage reply (draft 2 passed)',
    roleName: 'Privacy check',
    deptSlug: 'intake',
    canvasId: 'intake-camille',
    meta: 'Just now',
    approvalId: 'intake-camille'
  },
  {
    id: 'kdc-n2',
    column: 'n',
    title: 'Chair 2 Thu 10:00-11:00 AM hold for Miguel',
    roleName: 'Booking writer',
    deptSlug: 'scheduling',
    canvasId: 'sched-miguel',
    meta: '14 min ago',
    approvalId: 'sched-miguel'
  },
  {
    id: 'kdc-n3',
    column: 'n',
    title: 'Camille statement (₱11,200 net after LOA)',
    roleName: 'Billing writer',
    deptSlug: 'billing-hmo',
    canvasId: 'bill-camille',
    meta: '21 min ago',
    approvalId: 'bill-camille'
  },
  {
    id: 'kdc-n4',
    column: 'n',
    title: 'Paolo aftercare note & 2027-06-21 recall',
    roleName: 'Feedback analyst',
    deptSlug: 'post-care',
    canvasId: 'care-paolo',
    meta: '28 min ago',
    approvalId: 'care-paolo'
  },
  {
    id: 'kdc-n5',
    column: 'n',
    title: 'Draft PO ₱29,350 + Lidocaine quarantine',
    roleName: 'Inventory checker',
    deptSlug: 'inventory',
    canvasId: 'inv-bea',
    meta: '36 min ago',
    approvalId: 'inv-bea'
  },
  {
    id: 'kdc-d1',
    column: 'd',
    title: 'Andrea whitening fee quote approved',
    roleName: 'Triage writer',
    deptSlug: 'intake',
    canvasId: 'intake-andrea',
    meta: '09:10'
  },
  {
    id: 'kdc-d2',
    column: 'd',
    title: 'Andrea Chair 1 Fri 2:00-3:15 PM held',
    roleName: 'Slot & turnover check',
    deptSlug: 'scheduling',
    canvasId: 'sched-andrea',
    meta: '09:40'
  },
  {
    id: 'kdc-d3',
    column: 'd',
    title: 'Paolo prophylaxis receipt (₱2,500) saved',
    roleName: 'Fee & VAT check',
    deptSlug: 'billing-hmo',
    canvasId: 'bill-paolo',
    meta: '10:15'
  },
  {
    id: 'kdc-d4',
    column: 'd',
    title: 'Tricia whitening aftercare & CSAT 5/5',
    roleName: 'Feedback analyst',
    deptSlug: 'post-care',
    canvasId: 'care-tricia',
    meta: '10:45'
  },
  {
    id: 'kdc-d5',
    column: 'd',
    title: 'Mid-week autoclave & Composite A2 spot check',
    roleName: 'Inventory checker',
    deptSlug: 'inventory',
    canvasId: 'inv-spotcheck',
    meta: '11:05'
  }
]

const BUSY_STRIPS: BusyStripItem[] = [
  { roleName: 'Triage writer', doing: 'Draft 2 passed checks', progress: 92, status: 'Needs you', tone: 'w', canvasId: 'intake-camille' },
  { roleName: 'Clinical guard', doing: '4 of 4 rules enforced', progress: 100, status: 'Ready', tone: 'n', canvasId: 'intake-camille' },
  { roleName: 'Slot & turnover check', doing: 'Chair 2 buffer clear', progress: 100, status: 'Ready', tone: 'n', canvasId: 'sched-miguel' },
  { roleName: 'HMO LOA check', doing: 'LOA ₱4,000 applied', progress: 100, status: 'Ready', tone: 'n', canvasId: 'bill-camille' },
  { roleName: 'Feedback analyst', doing: 'CSAT 5/5 verified', progress: 90, status: 'Needs you', tone: 'w', canvasId: 'care-paolo' },
  { roleName: 'Expiry & quarantine check', doing: 'Lidocaine 24d flagged', progress: 100, status: 'Ready', tone: 'n', canvasId: 'inv-bea' }
]

const INITIAL_NOTIFICATIONS: NotificationItem[] = [
  {
    id: 'kdc-note-intake',
    deptSlug: 'intake',
    canvasId: 'intake-camille',
    kind: 'you',
    title: 'Triage reply ready for Camille Reyes',
    summary: 'Draft 2 removes clinical diagnosis, 500mg amoxicillin, and guarantee wording; cites RA 10173 consent.',
    time: '2 min ago',
    approvalId: 'intake-camille'
  },
  {
    id: 'kdc-note-sched',
    deptSlug: 'scheduling',
    canvasId: 'sched-miguel',
    kind: 'you',
    title: 'Chair 2 booking hold for Miguel Soriano',
    summary: 'Thu 10:00-11:00 AM cleared with 15 min sterilization turnover after 08:30-09:45 AM.',
    time: '14 min ago',
    approvalId: 'sched-miguel'
  },
  {
    id: 'kdc-note-bill',
    deptSlug: 'billing-hmo',
    canvasId: 'bill-camille',
    kind: 'you',
    title: 'Itemized statement for Camille Reyes',
    summary: 'Gross ₱15,200 less ₱4,000 Maxicare LOA-MAX-2026-0914 = ₱11,200 patient balance.',
    time: '21 min ago',
    approvalId: 'bill-camille'
  },
  {
    id: 'kdc-note-care',
    deptSlug: 'post-care',
    canvasId: 'care-paolo',
    kind: 'you',
    title: 'Aftercare note for Paolo Enriquez',
    summary: 'Routine mild cold sensitivity, recall set to 2027-06-21, CSAT 5/5.',
    time: '28 min ago',
    approvalId: 'care-paolo'
  },
  {
    id: 'kdc-note-inv',
    deptSlug: 'inventory',
    canvasId: 'inv-bea',
    kind: 'you',
    title: 'Draft supplier PO (₱29,350) ready',
    summary: 'Lidocaine LID-2025-11 24d QUARANTINE and Whitening Gel WHT-2026-02 47d USE_FIRST flagged for Nurse Bea Mendoza.',
    time: '36 min ago',
    approvalId: 'inv-bea'
  },
  {
    id: 'kdc-note-check-guard',
    deptSlug: 'intake',
    canvasId: 'intake-camille',
    kind: 'check',
    title: 'Clinical guard blocked draft 1 for Camille',
    summary: 'Caught diagnostic label, 500mg amoxicillin, permanent guarantee, and ₱15,000 veneer misquote.',
    time: '3 min ago'
  },
  {
    id: 'kdc-note-check-exp',
    deptSlug: 'inventory',
    canvasId: 'inv-bea',
    kind: 'check',
    title: 'Lidocaine lot exp 2027-01-14 quarantined',
    summary: '24 days to expiry triggered QUARANTINE flag and 6-unit reorder (₱8,700).',
    time: '37 min ago'
  },
  {
    id: 'kdc-note-news-andrea',
    deptSlug: 'intake',
    canvasId: 'intake-andrea',
    kind: 'news',
    title: 'Andrea Velasco fee inquiry passed first time',
    summary: 'Zero edits needed on prophylaxis and whitening fee quote.',
    time: '1 h ago'
  }
]

const KNOWLEDGE_SOURCES: KnowledgeSource[] = [
  {
    id: 'kb-clinic-fees',
    name: 'BGC Clinic Rate Card',
    summary: 'Approved preventive, restorative, and aesthetic fees with VAT classification',
    kind: 'sheet',
    usedBy: 'Policy research',
    lastRead: '2 min ago',
    previewColumns: ['Service', 'Fee (₱)', 'VAT Treatment', 'Note'],
    previewRows: [
      ['Consultation + OPG X-ray', '₱1,500', 'VAT-exempt', 'Required before veneer quote'],
      ['Oral prophylaxis', '₱2,500', 'VAT-exempt', 'Includes 6-month recall'],
      ['In-office whitening', '₱10,000', '+12% VAT (₱1,200)', 'Aesthetic procedure'],
      ['Porcelain veneers', '₱18,500/tooth', '+12% VAT', 'No permanent guarantee']
    ]
  },
  {
    id: 'kb-clinical-rules',
    name: 'Clinical Safety & Privacy Rules',
    summary: 'Non-diagnostic chat rules, antibiotic deferral, and RA 10173 consent wording',
    kind: 'doc',
    usedBy: 'Clinical guard',
    lastRead: '2 min ago',
    previewColumns: ['Rule', 'Status', 'Required Behavior'],
    previewRows: [
      ['No diagnosis over chat', 'Locked', 'Block clinical labels until in-person exam'],
      ['No antibiotic advice', 'Locked', 'Defer any Rx (e.g. amoxicillin) to dentist'],
      ['No outcome guarantees', 'Locked', 'Remove permanent or 100% guarantee phrases'],
      ['RA 10173 consent notice', 'Locked', 'Include data privacy notice before intake logging']
    ]
  },
  {
    id: 'kb-chairs',
    name: 'Chair Schedule & Turnover Rules',
    summary: 'Room turnover buffer and dentist chair assignments',
    kind: 'sheet',
    usedBy: 'Slot & turnover check',
    lastRead: '14 min ago',
    previewColumns: ['Chair', 'Dentist', 'Turnover Buffer', 'Sample Hold'],
    previewRows: [
      ['Chair 1', 'Dr. Rafael Cruz', '15 min sterilization', 'Fri 2:00-3:15 PM'],
      ['Chair 2', 'Dr. Rafael Cruz', '15 min sterilization', 'Thu 10:00-11:00 AM (after 08:30-09:45 AM)']
    ]
  },
  {
    id: 'kb-hmo',
    name: 'HMO LOA Coverage Table',
    summary: 'Active corporate dental plan caps, procedure codes, dentist PRC license refs, and LOA references',
    kind: 'sheet',
    usedBy: 'HMO LOA check',
    lastRead: '21 min ago',
    previewColumns: ['Provider', 'LOA Reference', 'Procedure Code / PRC Ref', 'Applied', 'Annual Cap', 'Remaining'],
    previewRows: [
      ['Maxicare', 'LOA-MAX-2026-0914', 'PRO-1110 / PRC-0048219', '₱4,000', '₱5,000', '₱1,000']
    ]
  },
  {
    id: 'kb-aftercare',
    name: 'Aftercare & Red-Flag Guide',
    summary: 'Routine post-cleaning guidance, >6/10 pain escalation rule, and urgent symptom triggers',
    kind: 'doc',
    usedBy: 'Aftercare writer',
    lastRead: '28 min ago',
    previewColumns: ['Symptom', 'Classification', 'Action'],
    previewRows: [
      ['Mild cold sensitivity', 'Routine', 'Lukewarm rinse + desensitizing paste'],
      ['Post-op pain >6/10', 'Escalation', 'Route directly to Dr. Bianca Santos'],
      ['Facial swelling or fever', 'Red flag', 'Urgent in-person or ER escalation'],
      ['Preventive checkup', 'Recall', 'Set 6-month recall (2027-06-21)']
    ]
  },
  {
    id: 'kb-inventory',
    name: 'Supply Par & Expiry Sheet',
    summary: 'Weekly SKUs, reorder unit prices, and <30d/<60d expiry rules',
    kind: 'sheet',
    usedBy: 'Expiry & quarantine check',
    lastRead: '36 min ago',
    previewColumns: ['SKU', 'Order Qty', 'Line Total', 'Expiry', 'Flag'],
    previewRows: [
      ['Lidocaine', '6 boxes x ₱1,450', '₱8,700', '2027-01-14 (24d)', 'QUARANTINE'],
      ['Whitening Gel', '5 x ₱2,800', '₱14,000', '2027-02-06 (47d)', 'USE_FIRST'],
      ['Composite A2', '0 (14/10)', '₱0', 'Clear', 'OK'],
      ['Sutures 3-0', '7 x ₱950', '₱6,650', 'Clear', 'OK']
    ]
  }
]

const PROMPTS: PromptRecord[] = [
  {
    id: 'kdc-p-lead',
    roleName: 'Intake lead',
    deptSlug: 'intake',
    icon: 'clipboard',
    instructions: 'You read a new patient message and split it into safety triage, fee lookup, and privacy checks.',
    inputs: ['Patient message', 'Clinic intake checklist'],
    guardrail: 'Never diagnose symptoms or reply directly to a patient.'
  },
  {
    id: 'kdc-p-research',
    roleName: 'Policy research',
    deptSlug: 'intake',
    icon: 'search',
    instructions: 'You look up approved BGC rate card fees and RA 10173 consent wording for the inquiry.',
    inputs: ['BGC Clinic Rate Card', 'Clinical Safety & Privacy Rules'],
    guardrail: 'Quote only verified table prices and never invent promos.'
  },
  {
    id: 'kdc-p-triage',
    roleName: 'Triage writer',
    deptSlug: 'intake',
    icon: 'pen',
    instructions: 'You draft a warm, plain-English WhatsApp reply covering exam options, exact fees, and urgent warning signs.',
    inputs: ['Policy research output', 'Clinical guard feedback'],
    guardrail: 'Zero diagnostic labels, zero antibiotic dosages, zero permanent guarantees.'
  },
  {
    id: 'kdc-p-privacy',
    roleName: 'Privacy check',
    deptSlug: 'intake',
    icon: 'file',
    instructions: 'You verify that every draft storing symptoms carries the RA 10173 Data Privacy consent notice.',
    inputs: ['Revised triage draft', 'RA 10173 guide'],
    guardrail: 'Always pause for Dr. Bianca Santos before saving to WhatsApp.'
  },
  {
    id: 'kdc-p-booking',
    roleName: 'Booking writer',
    deptSlug: 'scheduling',
    icon: 'pen',
    instructions: 'You draft an appointment confirmation matching the exact chair, time block, and 15 min sterilization note.',
    inputs: ['Slot & turnover check output', 'Prep checklist'],
    guardrail: 'Never alter confirmed room or time slots.'
  },
  {
    id: 'kdc-p-billing',
    roleName: 'Billing writer',
    deptSlug: 'billing-hmo',
    icon: 'pen',
    instructions: 'You draft an itemized patient statement showing VAT-exempt vs 12% VAT lines and Maxicare LOA balance.',
    inputs: ['Fee & VAT check output', 'HMO LOA check output', 'QBO preview'],
    guardrail: 'Keep QuickBooks Online read-only and match every Peso exactly.'
  },
  {
    id: 'kdc-p-aftercare',
    roleName: 'Aftercare writer',
    deptSlug: 'post-care',
    icon: 'pen',
    instructions: 'You write gentle, reassuring post-visit care tips grounded in the clinic aftercare guide.',
    inputs: ['Patient reply', 'Aftercare & Red-Flag Guide'],
    guardrail: 'Never prescribe medication or downplay swelling, pain, or fever.'
  },
  {
    id: 'kdc-p-feedback',
    roleName: 'Feedback analyst',
    deptSlug: 'post-care',
    icon: 'star',
    instructions: 'You verify CSAT scores, flag any urgent symptoms immediately, and confirm the 6-month recall date.',
    inputs: ['Patient reply', 'Recall date rule output'],
    guardrail: 'Escalate any red-flag symptom directly to Dr. Bianca Santos.'
  },
  {
    id: 'kdc-p-reorder',
    roleName: 'Reorder writer',
    deptSlug: 'inventory',
    icon: 'pen',
    instructions: 'You draft a concise supplier PO listing reorder quantities, unit costs, and expiry quarantine notes.',
    inputs: ['Par level check output', 'Expiry & quarantine check output'],
    guardrail: 'Never place orders automatically; wait for Dr. Bianca Santos.'
  },
  {
    id: 'kdc-p-inv-check',
    roleName: 'Inventory checker',
    deptSlug: 'inventory',
    icon: 'search',
    instructions: 'You cross-check every SKU count, unit price, expiry flag, and PO total against the weekly supply sheet.',
    inputs: ['Draft supplier PO', 'Supply Par & Expiry Sheet'],
    guardrail: 'Pause immediately if any unit price or line sum disagrees.'
  }
]

const INTEGRATIONS: IntegrationItem[] = [
  {
    id: 'WhatsApp',
    name: 'WhatsApp',
    summary: 'Holds approved patient triage, booking reminders, and aftercare drafts',
    group: 'msg',
    defaultConnected: true,
    icon: 'MessageCircle',
    tint: '#d7f0dc'
  },
  {
    id: 'Google Calendar',
    name: 'Google Calendar',
    summary: 'Chair 1 and Chair 2 holds with enforced 15 min sterilization turnover',
    group: 'data',
    defaultConnected: true,
    icon: 'CalendarCheck',
    tint: '#d3e5f7'
  },
  {
    id: 'Google Sheets',
    name: 'Google Sheets',
    summary: 'BGC rate card, HMO LOA caps, weekly supply par levels, and expiry logs',
    group: 'data',
    defaultConnected: true,
    icon: 'FileSpreadsheet',
    tint: '#d7ecd9'
  },
  {
    id: 'Airtable',
    name: 'Airtable',
    summary: 'Patient intake queue, consent logs, and 6-month preventive recall board',
    group: 'data',
    defaultConnected: true,
    icon: 'ClipboardList',
    tint: '#c6ece5'
  },
  {
    id: 'QuickBooks Online',
    name: 'QuickBooks Online',
    summary: 'Read-only invoice previews separating VAT-exempt care and 12% VAT aesthetics',
    group: 'data',
    defaultConnected: true,
    icon: 'Receipt',
    tint: '#d7ecd9'
  },
  {
    id: 'Gmail',
    name: 'Gmail',
    summary: 'Saves itemized patient statements and supplier PO drafts prior to approval',
    group: 'msg',
    defaultConnected: true,
    icon: 'Mail',
    tint: '#fde2de'
  },
  {
    id: 'Slack',
    name: 'Slack',
    summary: 'Sends Dr. Bianca Santos approval cards and Nurse Bea expiry alerts',
    group: 'msg',
    defaultConnected: true,
    icon: 'MessagesSquare',
    tint: '#e9d8f2'
  },
  {
    id: 'n8n',
    name: 'n8n',
    summary: 'Runs the 10 fixed clinical safety, turnover, VAT/HMO, and expiry rules',
    group: 'run',
    defaultConnected: true,
    icon: 'Workflow',
    tint: '#fbd3dc'
  },
  {
    id: 'Hermes',
    name: 'Hermes',
    summary: 'Runs the 10 tool-free clinic AI agents with strict JSON output',
    group: 'run',
    defaultConnected: true,
    icon: 'Bot',
    tint: '#c6ece5'
  },
  {
    id: 'OpenRouter',
    name: 'OpenRouter',
    summary: 'Provides free-tier models for sample drafting and review loops',
    group: 'run',
    defaultConnected: true,
    icon: 'Cpu',
    tint: '#e2e8ec'
  },
  {
    id: 'PhilHealth eClaims',
    name: 'PhilHealth eClaims',
    summary: 'Optional government claim status lookup and eligibility preview',
    group: 'data',
    defaultConnected: false,
    icon: 'ShieldCheck',
    tint: '#d3e5f7'
  },
  {
    id: 'Viber Business',
    name: 'Viber Business',
    summary: 'Optional secondary patient messaging channel for reminders',
    group: 'msg',
    defaultConnected: false,
    icon: 'MessageCircle',
    tint: '#e9d8f2'
  },
  {
    id: 'Inventory Webhook',
    name: 'Xero / Inventory Webhook',
    summary: 'Optional stockroom scan trigger syncing supplier PO drafts externally',
    group: 'run',
    defaultConnected: false,
    icon: 'Webhook',
    tint: '#fceee8'
  }
]

const AUTOMATION_META: Record<string, AutomationMeta> = {
  'Clinical guard': {
    trigger: 'Triage draft is submitted',
    does: 'Blocks diagnoses, antibiotic advice, outcome guarantees, and unapproved fees',
    lastRun: '2 min ago'
  },
  'Slot & turnover check': {
    trigger: 'Booking request arrives',
    does: 'Checks chair openings and enforces 15 min sterilization turnover buffer',
    lastRun: '14 min ago'
  },
  'Prep & safety check': {
    trigger: 'Chair slot clears buffer',
    does: 'Assigns nurse room prep and verifies intake consent card is queued',
    lastRun: '14 min ago'
  },
  'Fee & VAT check': {
    trigger: 'Completed visit lines arrive',
    does: 'Marks medical/dental care VAT-exempt and applies 12% VAT to aesthetics',
    lastRun: '21 min ago'
  },
  'HMO LOA check': {
    trigger: 'Gross visit fee computed',
    does: 'Applies Maxicare LOA coverage against annual cap and computes net balance',
    lastRun: '21 min ago'
  },
  'QBO preview sync': {
    trigger: 'HMO coverage is verified',
    does: 'Builds balanced read-only QuickBooks Online invoice preview',
    lastRun: '21 min ago'
  },
  'Check-in scheduler': {
    trigger: 'Post-visit reply received',
    does: 'Tracks 24-hour and 7-day comfort check-in cadence',
    lastRun: '28 min ago'
  },
  'Recall date rule': {
    trigger: 'Aftercare note drafted',
    does: 'Sets exact 6-month preventive recall date (2027-06-21)',
    lastRun: '28 min ago'
  },
  'Par level check': {
    trigger: 'Weekly supply scan imported',
    does: 'Calculates reorder quantities and PO line sums (₱29,350)',
    lastRun: '36 min ago'
  },
  'Expiry & quarantine check': {
    trigger: 'Par level check finishes',
    does: 'Flags <30d lots as QUARANTINE and <60d lots as USE_FIRST',
    lastRun: '36 min ago'
  }
}

const INITIAL_TEAM_MEMBERS: TeamMember[] = [
  {
    id: 'kdc-tm-bianca',
    name: 'Dr. Bianca Santos',
    role: 'Owner',
    summary: 'Medical Director approving triage replies, bookings, billing, aftercare, and POs',
    access: 'Full access',
    lastSeen: 'Just now',
    group: 'owner',
    active: true,
    avatarColor: '#c6ece5'
  },
  {
    id: 'kdc-tm-rafael',
    name: 'Dr. Rafael Cruz',
    role: 'Dentist',
    summary: 'Sees Chair 1 and Chair 2 consults, prophylaxis, and veneer evaluations',
    access: 'View Appointment & Recall only',
    lastSeen: '22 min ago',
    group: 'guest',
    active: true,
    avatarColor: '#d3e5f7'
  },
  {
    id: 'kdc-tm-bea',
    name: 'Nurse Bea Mendoza',
    role: 'Clinic Nurse',
    summary: 'Handles sterilization turnover, supply room scans, and quarantine tags',
    access: 'View Inventory & Expiry only',
    lastSeen: '36 min ago',
    group: 'guest',
    active: true,
    avatarColor: '#d7f0dc'
  }
]

const HELPER_ACCESS_OPTIONS = [
  'View Patient Intake & Triage only',
  'View Appointment & Recall only',
  'View Billing & HMO only',
  'View Post-Visit Care only',
  'View Inventory & Expiry only',
  'View all departments (read-only)'
] as const

const ACTIVITY_FEED: ActivityItem[] = [
  { id: 'kdc-act-1', title: 'Clinical guard blocked 500mg amoxicillin draft', deptSlug: 'intake', deptName: 'Patient Intake & Triage', width: 92 },
  { id: 'kdc-act-2', title: 'Chair 2 Thu 10:00-11:00 AM cleared buffer', deptSlug: 'scheduling', deptName: 'Appointment & Recall', width: 78 },
  { id: 'kdc-act-3', title: 'Maxicare LOA ₱4,000 applied (₱11,200 due)', deptSlug: 'billing-hmo', deptName: 'Billing & HMO', width: 84 },
  { id: 'kdc-act-4', title: 'Lidocaine exp 2027-01-14 quarantined', deptSlug: 'inventory', deptName: 'Inventory & Expiry', width: 88 },
  { id: 'kdc-act-5', title: 'Paolo recall set for 2027-06-21 (5/5 CSAT)', deptSlug: 'post-care', deptName: 'Post-Visit Care', width: 72 },
  { id: 'kdc-act-6', title: 'Whitening Gel 47d flagged USE_FIRST', deptSlug: 'inventory', deptName: 'Inventory & Expiry', width: 76 }
]

const MESSAGE_CHANNELS: MessageChannelItem[] = [
  { label: 'WhatsApp', count: 52, color: '#0f766e' },
  { label: 'Gmail', count: 22, color: '#c85a32' },
  { label: 'Slack', count: 16, color: '#1d5f78' },
  { label: 'Airtable', count: 10, color: '#4b5d63' }
]

const AVG_STEP_TIMES: AvgStepTimeItem[] = [
  { label: 'Intake', seconds: 5, color: DEPT_HUES.intake },
  { label: 'Sched', seconds: 3, color: DEPT_HUES.scheduling },
  { label: 'Billing', seconds: 4, color: DEPT_HUES['billing-hmo'] },
  { label: 'Care', seconds: 4, color: DEPT_HUES['post-care'] },
  { label: 'Stock', seconds: 3, color: DEPT_HUES.inventory }
]

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Main',
    items: [
      { id: 'home', label: 'Dashboard', icon: 'LayoutDashboard' },
      { id: 'agents', label: 'AI Agents', icon: 'Bot', count: AI_AGENTS.length },
      { id: 'brain', label: 'Brain & Memory', icon: 'Brain', showProposedBadge: true },
      { id: 'chat', label: 'Conversations', icon: 'MessagesSquare', count: INITIAL_CHAT_THREADS.length },
      { id: 'flows', label: 'Workflows', icon: 'Workflow' },
      { id: 'kanban', label: 'Task Board', icon: 'SquareKanban' },
      { id: 'know', label: 'Knowledge Base', icon: 'BookOpen' },
      { id: 'prompts', label: 'Prompt Library', icon: 'ScrollText' }
    ]
  },
  {
    title: 'Automation',
    items: [
      { id: 'links', label: 'Integrations', icon: 'Plug' },
      { id: 'autos', label: 'Automations', icon: 'Zap', count: AUTOMATIONS.length }
    ]
  },
  {
    title: 'Insights',
    items: [{ id: 'numbers', label: 'Analytics', icon: 'ChartColumn' }]
  },
  {
    title: 'Workspace',
    items: [
      { id: 'team', label: 'Team Members', icon: 'Users' },
      { id: 'notes', label: 'Notifications', icon: 'Bell', showUnreadBadge: true },
      { id: 'audit', label: 'Audit Logs', icon: 'ShieldCheck' },
      { id: 'settings', label: 'Settings', icon: 'Settings' }
    ]
  }
]

export const CLINIC_DATASET: DashboardDataset = {
  id: 'kalinaw-clinic',
  storageKey: 'kdc-demo-v2',
  themeClass: 'clinic-theme',
  brandName: 'Kalinaw Clinic',
  brandSubtitle: 'Dental & Aesthetics · BGC',
  brandIcon: 'HeartPulse',
  ownerLabel: 'Dr. Bianca Santos',
  ownerDisplayName: 'Dr. Bianca Santos (Medical Director)',
  backHref: '/#work-agents',
  backLabel: 'Back to portfolio',
  sampleNotice:
    'Sample data only for Kalinaw Dental & Aesthetics (BGC). No messages are sent, no orders are placed, and QuickBooks Online stays read-only.',
  exportFilename: 'kalinaw-clinic-audit-sample.csv',
  heroTaskId: 'intake-camille',
  defaultDeptSlug: 'intake',
  defaultChatId: 'chat-camille',
  avatarColors: ['#c6ece5', '#d3e5f7', '#fceee8', '#d7f0dc', '#e2e8ec'],
  darkDeptSlugs: ['intake', 'scheduling', 'billing-hmo', 'post-care', 'inventory'],
  deptHues: DEPT_HUES,
  deptDefaultHandler: {
    intake: 'Triage writer',
    scheduling: 'Booking writer',
    'billing-hmo': 'Billing writer',
    'post-care': 'Aftercare writer',
    inventory: 'Reorder writer'
  },
  deptToPrimaryTask: {
    intake: 'intake-camille',
    scheduling: 'sched-miguel',
    'billing-hmo': 'bill-camille',
    'post-care': 'care-paolo',
    inventory: 'inv-bea'
  },
  deptAliases: {
    billing: 'billing-hmo',
    care: 'post-care',
    triage: 'intake',
    recall: 'scheduling'
  },
  canvasTheme: {
    accent: '#c6ece5',
    accentSoft: '#e3f5f1',
    accentBg: '#f2faf8',
    accentBorder: '#9ed8cd',
    accentBorderStrong: '#7cc7b9',
    accentInk: '#0b5a54',
    accentInkMuted: '#0f766e',
    accentFrameBg: 'rgba(198, 236, 229, 0.26)',
    accentChipBg: '#f2faf8',
    accentChipBorder: '#b7dfd7',
    accentChipInk: '#0b5a54',
    accentDash: '#b7dfd7',
    accentDashWire: '#0f766e',
    olive: '#0f766e',
    ink: '#13252a',
    inkHover: '#1d3840',
    text: '#4b5d63',
    textMuted: '#6f8187',
    bg: '#f3f5f8',
    surface: '#f7fafb',
    surfaceAlt: '#fcfdfe',
    surfaceSoft: '#e9f1f0',
    tabTrack: '#e0e8ea',
    dot: '#c4d0d6',
    dotSwarm: '#cdd9dd',
    hair: '#e2e8ec',
    line: '#c4d0d6',
    borderCard: '#d4e0e4',
    good: '#166534',
    goodBg: '#e2f5ea',
    goodBorder: '#b2e2c4',
    wait: '#854d0e',
    waitBg: '#fef0cd',
    waitSurface: '#fff9e8',
    waitBorder: '#ebd296',
    waitStrong: '#c85a32',
    waitPill: '#f3cf6d',
    bad: '#9f2d20',
    badBg: '#fde2de',
    badWire: '#c94a38',
    badWireSoft: '#ebb7ae',
    badBorder: '#e58e80',
    checksFrameBg: 'rgba(243, 245, 248, 0.85)',
    checksFrameBorder: 'rgba(19, 37, 42, 0.16)',
    approvalFrameBg: 'rgba(254, 240, 205, 0.38)',
    approvalFrameBorder: 'rgba(181, 114, 18, 0.36)',
    approvalFrameTitle: '#6e3f0b',
    approvalFrameSub: '#855c24',
    chartDotOpacity: 0.2,
    minimapSwarmBg: '#e3f5f1',
    minimapChecksBg: '#e9f1f0',
    minimapApprovalBg: '#fef6e0',
    minimapIdleFill: '#c4d0d6',
    minimapViewportFill: 'rgba(15, 118, 110, 0.16)',
    gradeGoodColor: '#c85a32',
    gradeWatchColor: '#c94a38',
    chartCompareText: '#c4d0d6',
    darkDeptText: '#ffffff'
  },
  helperAccessOptions: HELPER_ACCESS_OPTIONS,
  roleKindLabel: {
    source: 'Where it starts',
    ai: 'AI agent',
    automation: 'Automation',
    person: 'Doctor approves',
    app: 'Where it is saved'
  },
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
  runs: RUNS,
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
  brain: CLINIC_BRAIN,
  copy: {
    home: {
      description: `Here is how Kalinaw Dental & Aesthetics' week is going across all ${RUNS.length} clinic departments (${BUILT_ROLES_COUNT} roles: ${ROLE_COUNTS.ai} AI agents and ${ROLE_COUNTS.automation} automations).`,
      watchCtaLabel: 'Watch clinical guard block amoxicillin draft',
      approvedKpiTitle: 'Replies & POs approved',
      approvedKpiSub: 'in 5 depts',
      rightFirstTimePct: 96,
      todayRightFirstTimeLabel: '96% right first time',
      loadFooter: `Sample week across all ${RUNS.length} Kalinaw Dental & Aesthetics departments (BGC).`,
      requestModalTitle: 'New patient inquiry',
      requestModalDesc:
        'Add a sample clinic request. It appears in Conversations, Task Board, Notifications, and Audit Logs.',
      requestNameLabel: 'Patient name',
      requestNamePlaceholder: 'e.g. Andrea Velasco',
      requestMessagePlaceholder: 'Ask about tooth sensitivity, whitening, Chair 2 slots, or HMO coverage...'
    },
    agents: {
      description: `${AI_AGENTS.length} AI agents that triage, draft, verify privacy, and summarize across all ${RUNS.length} clinic departments (plus ${ROLE_COUNTS.automation} fixed automations for ${BUILT_ROLES_COUNT} total roles).`,
      builtKpiDetail: `All ${RUNS.length} clinic departments covered`,
      builtSparkline: [4, 8, 12, 16, 18, 20, 20],
      modalTitle: 'How Kalinaw Clinic adds an agent',
      modalDesc: `All ${BUILT_ROLES_COUNT} sample roles (${ROLE_COUNTS.ai} AI agents and ${ROLE_COUNTS.automation} automations) across the ${RUNS.length} departments are active in this sample.`,
      modalFooterNote:
        'Sample overview only. Every AI agent runs tool-free inside Hermes and cannot send patient replies or place supplier orders alone.'
    },
    chat: {
      description: 'Sample WhatsApp, Gmail, and Slack threads across all 5 Kalinaw Clinic departments.',
      sampleCustomerLabel: 'Sample contact',
      ownerLabel: 'Dr. Bianca Santos'
    },
    workflows: {
      swarmDescription:
        'Level 1 overview: see which AI agents collaborate, which fixed n8n clinical and billing rules guard each draft, and open any task to replay its workflow.',
      swarmModelBadge: 'Uses free model + clinic rules',
      swarmFooterTitle: `All ${RUNS.length} Kalinaw Clinic departments are built`,
      swarmFooterBody: `Every department runs as a sample workflow (${BUILT_ROLES_COUNT} roles total: ${ROLE_COUNTS.ai} AI agents and ${ROLE_COUNTS.automation} fixed n8n automations). QuickBooks Online stays read-only and nothing sends without Dr. Bianca Santos approval.`,
      canvasCustomerLabel: 'Patient / Requester',
      bookedStatusDeptSlug: 'scheduling',
      bookedStatusLabel: 'Held',
      defaultAppLabel: 'app',
      approvalToastEmail: 'Approved in this sample. Draft saved (not sent or ordered).'
    },
    kanban: {
      description:
        'Every patient inquiry, chair booking, HMO statement, aftercare check-in, and supply PO from Queued to Done.',
      modalTitle: 'New queued task',
      modalDesc: 'Add a sample task to Queued. It persists in this browser session and logs to Audit Logs.',
      modalTitlePlaceholder: 'e.g. Confirm Friday whitening prep for Chair 1'
    },
    know: {
      description: 'The approved BGC fee tables, clinical safety rules, HMO caps, and stock sheets our roles may cite.',
      readTodayCount: 54,
      readTodayDetail: 'By Kalinaw Clinic roles',
      readTodaySparkline: [5, 7, 6, 9, 8, 10, 9],
      keptInValue: 'Google',
      keptInDetail: 'Sheets and Docs',
      whyTitle: 'Why this matters',
      whyBody:
        'Camille Reyes asked about lower-right molar sensitivity, 500mg amoxicillin, and porcelain veneers. Clinical guard sent draft 1 back after catching a diagnostic label, antibiotic suggestion, permanent guarantee, and ₱15,000 typo before Dr. Bianca Santos saw draft 2.',
      whyRows: [
        { label: 'Checked against', value: 'Clinical Safety & Privacy Rules' },
        { label: 'Caught by', value: 'Clinical guard' },
        { label: 'Sent to patient', value: 'No (Doctor gate)' }
      ],
      addModalTitle: 'Add a knowledge source',
      addModalDesc:
        'In a live clinic workspace, rate cards, HMO caps, and clinical safety wording stay in Google Sheets and Docs so Dr. Bianca Santos updates them once.',
      addModalSheetsTitle: 'Google Sheets (fixed fees & rules)',
      addModalSheetsBody:
        'BGC rate card, Chair turnover buffers, Maxicare LOA caps, weekly supply par levels, and expiry thresholds.',
      addModalDocsTitle: 'Google Docs (plain guidance)',
      addModalDocsBody:
        'Non-diagnostic intake wording, RA 10173 privacy notices, and calm aftercare guidance keep every patient reply safe.',
      addModalFooter: 'Sample dashboard only. No external Google Drive account is connected.'
    },
    prompts: {
      description: `The written instructions behind all ${PROMPTS.length} Kalinaw Clinic AI agents across ${RUNS.length} departments.`,
      defaultSelectedIndex: 2,
      draftModalRole: 'Post-op phone script drafter',
      draftModalDept: 'post-care',
      draftModalText:
        'You prepare a short comfort check-in script for Nurse Bea Mendoza after oral surgery.',
      draftModalGuardrail:
        'Never recommend prescription dosages or delay urgent care escalation.'
    },
    links: {
      description:
        'Connected tools across WhatsApp, Google Calendar, Google Sheets, Airtable, QuickBooks Online (read-only), Gmail, and Slack.',
      addModalDesc:
        'These connectors match a modern BGC dental and aesthetics clinic stack. In this sample, QuickBooks Online stays read-only and all messages stop at drafts.',
      addModalFooter:
        'Least-privilege defaults apply: no connector can send WhatsApp replies, post invoices, or submit supplier POs without Dr. Bianca Santos approval.'
    },
    autos: {
      description: `${AUTOMATIONS.length} deterministic n8n rules across all 5 clinic departments (clinical safety guard, 15 min sterilization turnover, VAT-exempt vs 12% VAT split, Maxicare LOA caps, 6-month recall, and expiry quarantine). Zero AI inside these steps.`,
      totalDetail: `${PLANNED_AUTOMATIONS} total across 5 departments`,
      defaultLatestName: 'Clinical guard',
      defaultLatestFallbackTime: '2 min'
    },
    analytics: {
      description: `Sample metrics across all ${BUILT_ROLES_COUNT} Kalinaw Clinic roles (${ROLE_COUNTS.ai} AI agents and ${ROLE_COUNTS.automation} automations across 5 departments).`,
      caught7d: '5',
      caught14d: '9',
      caught7dBars: [0, 1, 1, 0, 1, 1, 1],
      caught14dBars: [1, 0, 1, 2, 1, 2, 2],
      avgStepValue: '4 s',
      avgStepDetail: 'Rule-check latency before MD review',
      rightFirstTime7d: 96,
      rightFirstTime14d: 95,
      rightFirstTimeDelta7d: '2',
      rightFirstTimeDelta14d: '1',
      workByDeptDesc: 'Share of hand-offs across Intake, Scheduling, Billing & HMO, Post-Visit Care, and Inventory.',
      channelsSubtitle7d: 'Sample patient touchpoints this week',
      channelsSubtitle14d: 'Sample patient touchpoints over 14 days',
      channelsHeading: 'Where patients write',
      approvalOwnerLabel: 'Medical Director approval',
      deptShortLabels: {
        'Patient Intake & Triage': 'Intake',
        'Appointment & Recall': 'Sched',
        'Billing & HMO': 'Billing',
        'Post-Visit Care': 'Care',
        'Inventory & Expiry': 'Stock'
      }
    },
    brain: {
      ownerRulesHeading: 'Medical Director Rules',
      clientIndexHeading: 'Patient Index',
      clientNoun: 'patient'
    },
    team: {
      description:
        'Dr. Bianca Santos holds final approval. Dentists and clinic nurses receive view-only scope for their assigned department.',
      invitePlaceholder: 'Example: Front desk coordinator',
      changeModalDesc: 'Choose a view-only scope. Final sign-off stays locked to Dr. Bianca Santos.',
      inviteModalDesc: 'Team helpers receive view-only scope in this sample workspace.',
      defaultHelperRole: 'Clinic staff',
      defaultHelperAccessFallback: 'View Patient Intake & Triage only'
    },
    notes: {
      description: 'What awaits Dr. Bianca Santos approval and what clinical or expiry checks flagged.',
      deptIcons: {
        intake: 'HeartPulse',
        scheduling: 'CalendarCheck',
        'billing-hmo': 'Receipt',
        'post-care': 'Star',
        inventory: 'Package'
      }
    },
    audit: {
      description: 'Every step across Kalinaw Clinic plus live actions taken in this sample session. Newest first.'
    },
    settings: {
      description: 'Workspace preferences saved locally in your browser with locked clinical and privacy safety gates.',
      languageOptions: ['English (PH)', 'Filipino (draft notes)'],
      safetyCheckTitle: 'Enforce clinical & expiry rules',
      safetyCheckDesc: 'No diagnosis/Rx, RA 10173 & FEFO expiry'
    }
  }
}
