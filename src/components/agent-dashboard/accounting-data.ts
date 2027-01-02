import { ACCOUNTING_RUNS } from '@/content/accounting-runs'
import { countRoles, type AgentRun } from '@/lib/agent-run'

import { ACCOUNTING_BRAIN } from './accounting-brain'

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

/** Strips raw "Placeholder: " prefixes in UI display only; JSON source files stay untouched. */
function stripPlaceholder(text: string): string {
  const hadPrefix = /^Placeholder:\s*/i.test(text)
  const cleaned = text.replace(/^Placeholder:\s*/i, '')

  if (hadPrefix && cleaned.length > 0 && cleaned[0] >= 'a' && cleaned[0] <= 'z') {
    return cleaned[0].toUpperCase() + cleaned.slice(1)
  }

  return cleaned
}

function sanitizeRunForDisplay(run: AgentRun): AgentRun {
  if (!run.draft) return run

  return {
    ...run,
    request: { ...run.request, message: stripPlaceholder(run.request.message) },
    steps: run.steps.map(step => ({ ...step, detail: stripPlaceholder(step.detail) })),
    reply: { ...run.reply, body: stripPlaceholder(run.reply.body) }
  }
}

const SANITIZED_RUNS: AgentRun[] = ACCOUNTING_RUNS.map(sanitizeRunForDisplay)

const ROLE_COUNTS = countRoles(ACCOUNTING_RUNS)
const BUILT_ROLES_COUNT = ROLE_COUNTS.ai + ROLE_COUNTS.automation
const PLANNED_TOTAL_ROLES = 25
const PLANNED_AI_AGENTS = 10
const PLANNED_AUTOMATIONS = 15

const DEPT_HUES: Record<string, string> = {
  onboarding: '#25344b',
  bookkeeping: '#1d6f52',
  'financial-statements': '#b8522e',
  taxation: '#c97b2b',
  'period-close': '#0f766e',
  advisory: '#475569'
}

const DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const

/** One sample week across all 6 built accounting departments. */
const WEEK_BY_DEPT: Record<string, number[]> = {
  onboarding: [2, 1, 8, 9, 7, 10, 8],
  bookkeeping: [4, 2, 15, 17, 16, 19, 18],
  'financial-statements': [1, 1, 6, 8, 7, 9, 8],
  taxation: [2, 1, 11, 12, 14, 15, 13],
  'period-close': [2, 1, 9, 11, 10, 12, 10],
  advisory: [1, 0, 6, 7, 6, 6, 6]
}

const LAST_WEEK_SERIES = [9, 6, 40, 46, 43, 52, 48]

const sum = (values: number[]) => values.reduce((acc, value) => acc + value, 0)

const PER_DAY = DAYS.map((_, index) => sum(SANITIZED_RUNS.map(run => WEEK_BY_DEPT[run.slug]?.[index] ?? 0)))
const WEEK_TOTAL = sum(PER_DAY)
const LAST_WEEK_TOTAL = sum(LAST_WEEK_SERIES)

const ROLE_SCORES: Record<string, number> = {
  'Engagement planner': 96,
  'Fee & VAT check': 99,
  'Conflict & KYC check': 98,
  'Proposal writer': 93,
  'Duplicate bill check': 99,
  'EOPT VAT & ATC check': 99,
  'QBO ledger sync': 98,
  'Coding & receipt notes': 92,
  'Trial balance tie-out': 99,
  'BS & variance check': 98,
  'PFRS FS & Notes builder': 99,
  'FS, Notes & Audit drafter': 94,
  'Tax planner': 96,
  'Tax research': 97,
  'Tax memo writer': 84,
  'BIR tax & EAR check': 99,
  'Tax claim checker': 93,
  'Period completeness gate': 99,
  'Withholding Tax (WTax) engine': 99,
  'VAT & % Tax (2550Q / 2551Q) engine': 99,
  'Income Tax Return (ITR) engine': 99,
  'Cross-form BIR-to-FS tie-out': 99,
  'AI Tax Consultant': 95,
  'Filing & review scheduler': 98,
  'Client query summary': 92
}

function buildRoles(): RoleRecord[] {
  return SANITIZED_RUNS.flatMap(run => {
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

const AUTOMATION_ORDER = [
  'Withholding Tax (WTax) engine',
  'VAT & % Tax (2550Q / 2551Q) engine',
  'Income Tax Return (ITR) engine',
  'Period completeness gate',
  'Cross-form BIR-to-FS tie-out',
  'PFRS FS & Notes builder',
  'BIR tax & EAR check'
]

const ROLES: RoleRecord[] = buildRoles()
const AI_AGENTS: RoleRecord[] = ROLES.filter(role => role.kind === 'ai')

const AUTOMATIONS: RoleRecord[] = ROLES.filter(role => role.kind === 'automation').sort((a, b) => {
  const ai = AUTOMATION_ORDER.indexOf(a.name)
  const bi = AUTOMATION_ORDER.indexOf(b.name)

  if (ai === -1 && bi === -1) return 0
  if (ai === -1) return 1
  if (bi === -1) return -1

  return ai - bi
})

const TOP_ROLE_NAMES = [
  'Withholding Tax (WTax) engine',
  'VAT & % Tax (2550Q / 2551Q) engine',
  'Income Tax Return (ITR) engine',
  'BIR tax & EAR check',
  'Cross-form BIR-to-FS tie-out'
]

const TOP_ROLES: RoleRecord[] = TOP_ROLE_NAMES.map(name => ROLES.find(role => role.name === name)).filter(
  (role): role is RoleRecord => Boolean(role)
)

const ONBOARDING_RUN = SANITIZED_RUNS.find(run => run.slug === 'onboarding') ?? SANITIZED_RUNS[0]
const BOOKKEEPING_RUN = SANITIZED_RUNS.find(run => run.slug === 'bookkeeping') ?? SANITIZED_RUNS[0]
const FS_RUN = SANITIZED_RUNS.find(run => run.slug === 'financial-statements') ?? SANITIZED_RUNS[0]
const TAXATION_RUN = SANITIZED_RUNS.find(run => run.slug === 'taxation') ?? SANITIZED_RUNS[0]
const PERIOD_CLOSE_RUN = SANITIZED_RUNS.find(run => run.slug === 'period-close') ?? SANITIZED_RUNS[0]
const ADVISORY_RUN = SANITIZED_RUNS.find(run => run.slug === 'advisory') ?? SANITIZED_RUNS[0]

/** Secondary sample run for Client Onboarding: Manila Bean Coffee Studio (Non-VAT Sole Prop). */
const ONB_MANILA_RUN: AgentRun = {
  ...ONBOARDING_RUN,
  title: 'Bookkeeping retainer proposal for Manila Bean',
  approve: 'Approve proposal draft',
  request: {
    name: 'Elena Reyes (Manila Bean Coffee Studio)',
    message: 'Sample TIN 412-558-901-000 (DTI Non-VAT Sole Prop). Requesting 3 months of Monthly Bookkeeping & AP/AR plus Payroll & Statutory Compliance Add-On.'
  },
  steps: [
    {
      from: 'intake',
      to: 'planner',
      title: 'Onboarding request received',
      detail: 'Captures Manila Bean Coffee Studio (elena@example.com), DTI BN registration, BIR 2303 (Non-VAT), and 4 KYC documents.',
      status: 'done',
      at: 0
    },
    {
      from: 'planner',
      to: 'fee_vat',
      title: 'Engagement scope planned',
      detail: 'Scopes monthly bookkeeping, Non-VAT 2551Q/1701Q filings, and statutory payroll remittance deliverables.',
      status: 'done',
      at: 14
    },
    {
      from: 'fee_vat',
      to: 'conflict_kyc',
      title: '12% VAT fee schedule calculated',
      detail: 'Computes ₱78,000 VAT-exclusive subtotal, ₱9,360 12% VAT, ₱87,360 gross total, and ₱43,680 (50%) retainer.',
      status: 'done',
      at: 15
    },
    {
      from: 'conflict_kyc',
      to: 'proposal',
      title: 'Conflict and KYC checks passed',
      detail: 'Validates TIN 412-558-901-000 format, zero conflicts in Client Index, and all 4 KYC documents.',
      status: 'done',
      at: 16,
      checks: [
        { label: 'Philippine TIN format valid', ok: true },
        { label: 'No conflict of interest with existing clients', ok: true },
        { label: 'Required KYC documents complete', ok: true }
      ]
    },
    {
      from: 'proposal',
      to: 'partner',
      title: 'Managing Partner review requested',
      detail: 'Proposal drafted and every Peso amount verified against the engagement rate card.',
      status: 'waiting',
      at: 42,
      checks: [{ label: 'Every Peso amount matches the 12% VAT fee schedule', ok: true }]
    },
    {
      from: 'partner',
      to: 'gmail',
      title: 'Gmail draft saved and HubSpot deal opened',
      detail: 'Saved as a Gmail draft to elena@example.com with HubSpot deal staged. No email auto-sent.',
      status: 'done'
    }
  ],
  reply: {
    subject: 'Engagement proposal for Manila Bean Coffee Studio',
    body: 'Hi Elena, your 3-month bookkeeping and payroll add-on fee summary for Manila Bean Coffee Studio (Non-VAT Sole Prop, TIN 412-558-901-000) is ₱78,000 VAT-exclusive, ₱9,360 12% VAT, and ₱87,360 gross total (₱43,680 retainer). Sample draft only.'
  }
}

/** Secondary sample run for Bookkeeping & AP/AR: Cavite Cold Brew Co. */
const BK_CAVITE_RUN: AgentRun = {
  ...BOOKKEEPING_RUN,
  title: 'August vendor bills closed cleanly',
  approve: 'Approve close log',
  request: {
    name: 'Cavite Cold Brew Co. (2026-08)',
    message: 'Sample QBO read-only batch of 3 VAT Sales Invoices with supporting PDFs in Google Drive.'
  },
  steps: [
    {
      from: 'bills',
      to: 'dup_check',
      title: 'QBO bills and receipts pulled',
      detail: 'Reads 3 vendor bills (read-only) and matches VAT Sales Invoices in Google Drive.',
      status: 'done',
      at: 0
    },
    {
      from: 'dup_check',
      to: 'eopt_check',
      title: 'Zero duplicate bills detected',
      detail: 'All 3 invoice numbers are unique against posted QBO history.',
      status: 'done',
      at: 2
    },
    {
      from: 'eopt_check',
      to: 'qbo_sync',
      title: 'EOPT VAT and EWT verified',
      detail: 'Allows ₱21,600 input VAT on ₱180,000 net VAT Sales Invoices and computes ₱3,600 EWT.',
      status: 'done',
      at: 3
    },
    {
      from: 'qbo_sync',
      to: 'coding_notes',
      title: 'Balanced DR = CR journal preview verified',
      detail: '₱201,600 debits equal ₱201,600 credits (₱198,000 net AP + ₱3,600 EWT payable).',
      status: 'done',
      at: 4
    },
    {
      from: 'coding_notes',
      to: 'partner',
      title: 'Managing Partner approval requested',
      detail: 'Close log notes verified peso-for-peso against all 3 bills.',
      status: 'waiting',
      at: 28,
      checks: [{ label: 'Every Peso amount matches the bookkeeping close checks', ok: true }]
    },
    {
      from: 'partner',
      to: 'sheets',
      title: 'Close summary appended to Google Sheets',
      detail: 'Logged 3 clean bills with QBO kept strictly read-only.',
      status: 'done'
    }
  ],
  reply: {
    subject: 'Cavite Cold Brew Co. August close summary',
    body: '3 unique bills closed totaling ₱201,600 gross, ₱21,600 valid input VAT, and ₱3,600 EWT. Balanced DR = CR. Sample record only.'
  }
}

/** Secondary sample run for Financial Statements: Southgate Packaging Inc. */
const FS_SOUTHGATE_RUN: AgentRun = {
  ...FS_RUN,
  title: 'Q2 2026 PFRS for SMEs FS pack',
  approve: 'Approve FS pack draft',
  request: {
    name: 'Southgate Packaging Inc. (Q2 2026)',
    message: 'Sample Q2 2026 trial balance read-only report under PFRS for SMEs in Philippine Peso (₱).'
  },
  steps: [
    {
      from: 'trial_balance',
      to: 'tb_tieout',
      title: 'QBO trial balance report loaded',
      detail: 'Reads 16 accounts from QBO TrialBalance Get Report (read-only).',
      status: 'done',
      at: 0
    },
    {
      from: 'tb_tieout',
      to: 'bs_variance',
      title: 'Trial balance tied out peso-for-peso',
      detail: 'Confirms ₱5,120,000 DR equals ₱5,120,000 CR with ₱0 difference.',
      status: 'done',
      at: 2
    },
    {
      from: 'bs_variance',
      to: 'fs_pack',
      title: 'Balance sheet balanced',
      detail: 'Assets ₱3,240,000 = Liabilities ₱1,120,000 + Equity ₱2,120,000. Zero moves over 15%.',
      status: 'done',
      at: 3
    },
    {
      from: 'fs_pack',
      to: 'commentary',
      title: 'PFRS for SMEs FS pack assembled',
      detail: 'Revenue ₱1,880,000, gross profit ₱658,000 (35%), net income ₱196,000 (10.4%).',
      status: 'done',
      at: 4
    },
    {
      from: 'commentary',
      to: 'partner',
      title: 'Managing Partner approval requested',
      detail: 'Commentary matches every figure in the Q2 FS pack.',
      status: 'waiting',
      at: 36,
      checks: [{ label: 'Every Peso figure matches the PFRS FS pack', ok: true }]
    },
    {
      from: 'partner',
      to: 'gmail',
      title: 'FS transmittal saved as Gmail draft',
      detail: 'Saved to grace@example.com in Gmail drafts. Not filed with BIR or SEC.',
      status: 'done'
    }
  ],
  reply: {
    subject: 'Southgate Packaging Inc. Q2 2026 PFRS FS Pack',
    body: 'Trial balance tied at ₱5,120,000 DR = CR. Assets ₱3,240,000 = Liabilities ₱1,120,000 + Equity ₱2,120,000. Net income ₱196,000. Sample draft only.'
  }
}

/** Secondary sample run for Taxation: Cavite Cold Brew Co. clean 2550Q. */
const TAX_CAVITE_RUN: AgentRun = {
  ...TAXATION_RUN,
  title: 'Clean Q2 2550Q VAT reconciliation',
  approve: 'Approve the tax pack',
  mustSendBack: false,
  request: {
    name: 'Liza Mendoza (Cavite Cold Brew Co.)',
    message: 'Sample Q2 2026 BIR 2550Q VAT pack with all VAT Sales Invoices validated.'
  },
  steps: [
    {
      from: 'client',
      to: 'tax-lead',
      title: 'Liza submits Q2 VAT review request',
      detail: 'Cavite Cold Brew Co. (sample TIN 007-993-210-000) submits ₱1,600,000 net sales of goods.',
      status: 'done',
      at: 0
    },
    {
      from: 'tax-lead',
      to: 'tax-research',
      title: 'Tax planner splits the review',
      detail: 'Confirms EOPT VAT Sales Invoices and 12% output VAT schedule.',
      status: 'done',
      at: 28
    },
    {
      from: 'tax-research',
      to: 'tax-memo',
      title: 'Tax research compiles verified facts',
      detail: 'Output VAT ₱192,000 vs valid input VAT ₱118,800 across 6 VAT Sales Invoices.',
      status: 'done',
      at: 54
    },
    {
      from: 'tax-memo',
      to: 'bir-check',
      title: 'Tax memo writer drafts version 1',
      detail: 'Reconciles 2550Q net VAT payable of ₱73,200.',
      status: 'done',
      at: 88
    },
    {
      from: 'bir-check',
      to: 'tax-checker',
      title: 'BIR tax & EAR rule check passes first time',
      detail: 'Zero disallowances required; EAR falls under the 0.50% cap (₱8,000 max).',
      status: 'done',
      at: 89,
      checks: [
        { label: 'RR 10-2002 EAR cap satisfied', ok: true },
        { label: 'EOPT RA 11976 VAT Sales Invoices complete', ok: true }
      ]
    },
    {
      from: 'tax-checker',
      to: 'partner',
      title: 'Managing Partner approval requested',
      detail: 'Tax claim checker passes with zero unsupported claims.',
      status: 'waiting',
      at: 112,
      checks: [{ label: 'Zero unsupported claims or BIR audit guarantees', ok: true }]
    },
    {
      from: 'partner',
      to: 'gmail',
      title: 'Approved draft saved in Gmail and ClickUp',
      detail: 'Draft saved for liza@example.com with Q2 filing task staged in ClickUp.',
      status: 'done'
    }
  ],
  reply: {
    subject: '2026-Q2 BIR 2550Q Review: Cavite Cold Brew Co.',
    body: 'Output VAT ₱192,000 less valid input VAT ₱118,800 = ₱73,200 net VAT payable. All invoices meet EOPT RA 11976 requirements. Sample draft only.'
  }
}

/** Secondary sample run for Advisory & Care: Southgate Packaging deadline check. */
const ADV_SOUTHGATE_RUN: AgentRun = {
  ...ADVISORY_RUN,
  title: 'BIR 1601-EQ & 0619-E deadline reminder',
  approve: 'Approve advisory reply',
  request: {
    name: 'Grace Lim (Southgate Packaging Inc.)',
    message: 'Sample: When are our next monthly 0619-E and quarterly 1601-EQ EWT filings due?'
  },
  steps: [
    {
      from: 'client',
      to: 'advisory-drafter',
      title: 'Grace asks about EWT due dates',
      detail: 'Query matched to Southgate Packaging Inc. and the BIR filing calendar.',
      status: 'done',
      at: 0
    },
    {
      from: 'advisory-drafter',
      to: 'scheduler',
      title: 'AI Tax Consultant prepares grounded guidance',
      detail: 'Cites 0619-E (10th of following month), 1601-EQ (month-end after quarter close), and 2551Q (3% non-VAT) rules.',
      status: 'done',
      at: 26,
      checks: [{ label: 'Zero invented tax rates or BIR audit guarantees', ok: true }]
    },
    {
      from: 'scheduler',
      to: 'query-summary',
      title: 'Weekday filing dates rolled',
      detail: '1601-EQ moves from Saturday Oct 31 to Monday 2 November 2026; 0619-E due Tuesday 10 November 2026.',
      status: 'done',
      at: 27
    },
    {
      from: 'query-summary',
      to: 'partner',
      title: 'Managing Partner approval requested',
      detail: 'Topic count updated against the client query log.',
      status: 'waiting',
      at: 44,
      checks: [{ label: 'Topic counts match client query log', ok: true }]
    },
    {
      from: 'partner',
      to: 'gmail',
      title: 'Draft saved in Gmail and call added to Calendar',
      detail: 'Saved to grace@example.com in Gmail drafts and logged in Advisory sheet.',
      status: 'done'
    }
  ],
  reply: {
    subject: 'Upcoming BIR EWT deadlines: 1601-EQ and 0619-E',
    body: 'Hi Grace, BIR Form 1601-EQ + QAP is due Monday 2 November 2026 and Form 0619-E is due Tuesday 10 November 2026. Sample draft only.'
  }
}

const SUB_NODES_BY_DEPT: Record<string, Record<string, NodeSubNode[]>> = {
  onboarding: {
    planner: [
      { id: 'onb-p-model', label: 'Free model', detail: 'Scopes client engagement', kind: 'model', icon: 'cpu' },
      { id: 'onb-p-mem', label: 'Client Index', detail: 'Brain Layer 2 profiles', kind: 'memory', icon: 'book' },
      { id: 'onb-p-rule', label: 'Scope only', detail: 'No email sent directly', kind: 'rule', icon: 'shield' }
    ],
    proposal: [
      { id: 'onb-w-model', label: 'Free model', detail: 'Drafts plain proposal', kind: 'model', icon: 'cpu' },
      { id: 'onb-w-sheet', label: 'Rate card', detail: '12% VAT fee schedule', kind: 'tool', icon: 'sheet' },
      { id: 'onb-w-rule', label: 'Verified sums', detail: 'Code checks every Peso', kind: 'rule', icon: 'shield' }
    ]
  },
  bookkeeping: {
    dup_check: [
      { id: 'bk-d-mem', label: 'Already Reported', detail: 'Brain Layer 3 dedup log', kind: 'memory', icon: 'book' }
    ],
    coding_notes: [
      { id: 'bk-c-model', label: 'Free model', detail: 'Writes close recap', kind: 'model', icon: 'cpu' },
      { id: 'bk-c-sheet', label: 'Chart of Accounts', detail: 'PFRS & ATC mapping', kind: 'tool', icon: 'sheet' },
      { id: 'bk-c-rule', label: 'QBO read-only', detail: 'Never alters ledger', kind: 'rule', icon: 'shield' }
    ]
  },
  'financial-statements': {
    commentary: [
      { id: 'fs-c-model', label: 'Free model', detail: 'Drafts FS, Notes 1-11 & audit note', kind: 'model', icon: 'cpu' },
      { id: 'fs-c-doc', label: 'PFRS for SMEs', detail: 'Brain Layer 2 & checklist', kind: 'memory', icon: 'book' },
      { id: 'fs-c-rule', label: 'Peso-for-peso', detail: 'Matches TB tie-out', kind: 'rule', icon: 'shield' }
    ]
  },
  taxation: {
    'tax-lead': [
      { id: 'tx-l-model', label: 'Free model', detail: 'Plans Q3 BIR review', kind: 'model', icon: 'cpu' },
      { id: 'tx-l-rule', label: 'Plan only', detail: 'Splits items to research', kind: 'rule', icon: 'shield' }
    ],
    'tax-research': [
      { id: 'tx-r-model', label: 'Free model', detail: 'Lists BIR & QBO facts', kind: 'model', icon: 'cpu' },
      { id: 'tx-r-sheet', label: 'BIR rules', detail: 'RR 10-2002 & EOPT sheet', kind: 'tool', icon: 'sheet' }
    ],
    'tax-memo': [
      { id: 'tx-m-model', label: 'Free model', detail: 'Drafts Q3 tax memo', kind: 'model', icon: 'cpu' },
      { id: 'tx-m-sheet', label: 'Tax schedules', detail: '2550Q, 1601-EQ, 1702Q', kind: 'tool', icon: 'sheet' },
      { id: 'tx-m-rule', label: 'Rule caps only', detail: 'Enforces EAR & VAT rules', kind: 'rule', icon: 'shield' }
    ],
    'bir-check': [
      { id: 'tx-b-mem', label: 'Already Reported', detail: 'Brain Layer 3 dedup log', kind: 'memory', icon: 'book' }
    ],
    'tax-checker': [
      { id: 'tx-c-model', label: 'Free model', detail: 'Checks tax claims', kind: 'model', icon: 'cpu' },
      { id: 'tx-c-doc', label: 'BIR tax guide', detail: 'No audit guarantees', kind: 'memory', icon: 'file' },
      { id: 'tx-c-rule', label: 'Partner gate', detail: 'Always pauses for sign-off', kind: 'rule', icon: 'shield' }
    ]
  },
  'period-close': {
    'completeness-gate': [
      { id: 'pc-g-sheet', label: 'Sheets / QBO', detail: 'Reads workbook tabs + TB', kind: 'tool', icon: 'sheet' },
      { id: 'pc-g-rule', label: 'Gate check', detail: 'Ready_for_Close & TINs', kind: 'rule', icon: 'shield' }
    ],
    'wtax-engine': [
      { id: 'pc-w-sheet', label: '1601-C / EQ / FQ', detail: 'Comp, EWT & Final WT', kind: 'tool', icon: 'sheet' },
      { id: 'pc-w-mem', label: 'Learned Memory', detail: 'Skip 0619-E/F on Q-end', kind: 'memory', icon: 'book' }
    ],
    'vat-pct-engine': [
      { id: 'pc-v-sheet', label: '2550Q / 2551Q', detail: '12% VAT or 3% Non-VAT', kind: 'tool', icon: 'sheet' }
    ],
    'itr-engine': [
      { id: 'pc-i-sheet', label: '1701Q / 1702Q', detail: '8%/OSD or RCIT/MCIT', kind: 'tool', icon: 'sheet' }
    ],
    'close-reconciler': [
      { id: 'pc-r-doc', label: 'BIR-to-FS Tie-Out', detail: 'Notes 1-11 & Audit draft', kind: 'memory', icon: 'book' }
    ]
  },
  advisory: {
    'advisory-drafter': [
      { id: 'adv-d-model', label: 'Free model', detail: 'Answers BIR query', kind: 'model', icon: 'cpu' },
      { id: 'adv-d-doc', label: 'Tax calendar', detail: 'Brain Layer 4 & holidays', kind: 'memory', icon: 'book' },
      { id: 'adv-d-rule', label: 'Guide rates only', detail: 'No invented rulings', kind: 'rule', icon: 'shield' }
    ],
    'query-summary': [
      { id: 'adv-q-model', label: 'Free model', detail: 'Groups repeat topics', kind: 'model', icon: 'cpu' },
      { id: 'adv-q-sheet', label: 'Query log', detail: 'Exact client counts', kind: 'tool', icon: 'sheet' }
    ]
  }
}

const GROUP_FRAMES_BY_DEPT: Record<string, NodeGroupFrame[]> = {
  onboarding: [
    {
      id: 'onb-intake',
      title: '1. Intake & Scoping',
      subtitle: 'Reads client form and defines engagement deliverables',
      placeIds: ['intake', 'planner'],
      tone: 'swarm'
    },
    {
      id: 'onb-checks',
      title: '2. Fixed n8n Checks',
      subtitle: 'Computes 12% VAT, TIN format, conflict, and KYC screening',
      placeIds: ['fee_vat', 'conflict_kyc'],
      tone: 'checks'
    },
    {
      id: 'onb-approval',
      title: '3. Proposal, Approval & Save',
      subtitle: 'Drafts proposal and pauses before Gmail draft + HubSpot',
      placeIds: ['proposal', 'partner', 'gmail'],
      tone: 'approval'
    }
  ],
  bookkeeping: [
    {
      id: 'bk-checks',
      title: '1. QBO Read & Rule Checks',
      subtitle: 'Duplicate check, EOPT VAT, ATC EWT, and DR = CR preview',
      placeIds: ['bills', 'dup_check', 'eopt_check', 'qbo_sync'],
      tone: 'checks'
    },
    {
      id: 'bk-ai',
      title: '2. AI Coding Notes',
      subtitle: 'Plain-English recap of exceptions and account codes',
      placeIds: ['coding_notes'],
      tone: 'swarm'
    },
    {
      id: 'bk-approval',
      title: '3. Partner Approval & Log',
      subtitle: 'Pauses before saving close summary to Google Sheets',
      placeIds: ['partner', 'sheets'],
      tone: 'approval'
    }
  ],
  'financial-statements': [
    {
      id: 'fs-checks',
      title: '1. TB Tie-Out & FS Pack',
      subtitle: 'Verifies DR = CR, A = L + E, >15% moves, PFRS pack',
      placeIds: ['trial_balance', 'tb_tieout', 'bs_variance', 'fs_pack'],
      tone: 'checks'
    },
    {
      id: 'fs-ai',
      title: '2. AI Commentary',
      subtitle: 'Writes executive summary verified peso-for-peso',
      placeIds: ['commentary'],
      tone: 'swarm'
    },
    {
      id: 'fs-approval',
      title: '3. Partner Approval & Save',
      subtitle: 'Pauses before saving FS transmittal in Gmail drafts',
      placeIds: ['partner', 'gmail'],
      tone: 'approval'
    }
  ],
  taxation: [
    {
      id: 'tax-swarm',
      title: '1. Tax Agent Swarm',
      subtitle: 'Splits review, compiles BIR facts, and drafts the memo',
      placeIds: ['client', 'tax-lead', 'tax-research', 'tax-memo'],
      tone: 'swarm'
    },
    {
      id: 'tax-checks',
      title: '2. Fixed BIR Rule Check',
      subtitle: 'Catches RR 10-2002 EAR excess & EOPT input VAT, loops back',
      placeIds: ['bir-check', 'tax-checker'],
      tone: 'checks'
    },
    {
      id: 'tax-approval',
      title: '3. Partner Approval & Save',
      subtitle: 'Pauses before Gmail draft and ClickUp filing task',
      placeIds: ['partner', 'gmail'],
      tone: 'approval'
    }
  ],
  'period-close': [
    {
      id: 'pc-intake',
      title: '1. Trigger & Completeness Gate',
      subtitle: 'Fires on Ready_for_Close and verifies TINs, bank recon & DR = CR',
      placeIds: ['client', 'completeness-gate'],
      tone: 'swarm'
    },
    {
      id: 'pc-engines',
      title: '2. WTax, VAT / % Tax, ITR & Tie-Out',
      subtitle: 'Runs 1601-C/EQ/FQ, 2550Q/2551Q, 1701Q/1702Q & cross-form FS check',
      placeIds: ['wtax-engine', 'vat-pct-engine', 'itr-engine', 'close-reconciler'],
      tone: 'checks'
    },
    {
      id: 'pc-approval',
      title: '3. Partner Approval & Save',
      subtitle: 'Pauses before Gmail transmittal draft and ClickUp filing checklist',
      placeIds: ['partner', 'gmail'],
      tone: 'approval'
    }
  ],
  advisory: [
    {
      id: 'adv-swarm',
      title: '1. Advisory & Scheduler',
      subtitle: 'Drafts grounded reply and rolls weekend BIR dates',
      placeIds: ['client', 'advisory-drafter', 'scheduler'],
      tone: 'swarm'
    },
    {
      id: 'adv-summary',
      title: '2. Query Summary Agent',
      subtitle: 'Groups repeat client tax questions with exact counts',
      placeIds: ['query-summary'],
      tone: 'checks'
    },
    {
      id: 'adv-approval',
      title: '3. Partner Approval & Save',
      subtitle: 'Pauses before Gmail draft and Calendar review call',
      placeIds: ['partner', 'gmail'],
      tone: 'approval'
    }
  ]
}

const TASK_RUNS: TaskRun[] = [
  {
    id: 'tax-marco',
    deptSlug: 'taxation',
    title: 'Q3 BIR tax pack for Harbourline Roasters',
    customer: 'Marco Santos',
    summary: 'RR 10-2002 EAR check disallows ₱69,000 excess & ₱4,800 non-VAT input VAT, loops back, and pauses at Partner.',
    status: 'waiting',
    isPrimary: true,
    badgeLabel: 'Needs you',
    startedLabel: '2 min ago',
    run: TAXATION_RUN,
    subNodes: SUB_NODES_BY_DEPT.taxation,
    groupFrames: GROUP_FRAMES_BY_DEPT.taxation,
    notes: 'Hero send-back loop backed by taxation.json.'
  },
  {
    id: 'tax-cavite',
    deptSlug: 'taxation',
    title: 'Q2 2550Q VAT pack for Cavite Cold Brew',
    customer: 'Liza Mendoza',
    summary: 'Clean 2550Q VAT return (₱73,200 payable). Passed BIR check on draft 1 and approved.',
    status: 'approved',
    isPrimary: false,
    badgeLabel: 'Approved',
    startedLabel: 'Today 09:30',
    run: TAX_CAVITE_RUN,
    subNodes: SUB_NODES_BY_DEPT.taxation,
    groupFrames: GROUP_FRAMES_BY_DEPT.taxation,
    notes: 'Secondary sample task.'
  },
  {
    id: 'onb-marco',
    deptSlug: 'onboarding',
    title: 'Engagement proposal for Harbourline Roasters',
    customer: 'Marco Santos',
    summary: '₱90,000 subtotal + ₱10,800 12% VAT = ₱100,800 gross (₱50,400 retainer). TIN & KYC passed.',
    status: 'waiting',
    isPrimary: true,
    badgeLabel: 'Needs you',
    startedLabel: '12 min ago',
    run: ONBOARDING_RUN,
    subNodes: SUB_NODES_BY_DEPT.onboarding,
    groupFrames: GROUP_FRAMES_BY_DEPT.onboarding,
    notes: 'Backed by onboarding.json.'
  },
  {
    id: 'onb-manila',
    deptSlug: 'onboarding',
    title: 'Engagement proposal for Manila Bean',
    customer: 'Elena Reyes',
    summary: 'Bookkeeping + payroll add-on (₱87,360 gross). KYC passed and proposal approved.',
    status: 'approved',
    isPrimary: false,
    badgeLabel: 'Approved',
    startedLabel: 'Today 09:15',
    run: ONB_MANILA_RUN,
    subNodes: SUB_NODES_BY_DEPT.onboarding,
    groupFrames: GROUP_FRAMES_BY_DEPT.onboarding,
    notes: 'Secondary sample task.'
  },
  {
    id: 'bk-marco',
    deptSlug: 'bookkeeping',
    title: 'Q3 September close for Harbourline Roasters',
    customer: 'Marco Santos',
    summary: 'Holds duplicate SI-8820 (₱44,800), disallows ₱4,800 non-VAT input VAT, DR = CR = ₱488,000.',
    status: 'waiting',
    isPrimary: true,
    badgeLabel: 'Needs you',
    startedLabel: '22 min ago',
    run: BOOKKEEPING_RUN,
    subNodes: SUB_NODES_BY_DEPT.bookkeeping,
    groupFrames: GROUP_FRAMES_BY_DEPT.bookkeeping,
    notes: 'Backed by bookkeeping.json.'
  },
  {
    id: 'bk-cavite',
    deptSlug: 'bookkeeping',
    title: 'August bills close for Cavite Cold Brew',
    customer: 'Liza Mendoza',
    summary: '3 clean VAT Sales Invoices (₱201,600 gross, ₱21,600 input VAT). Logged in Sheets.',
    status: 'done',
    isPrimary: false,
    badgeLabel: 'Closed',
    startedLabel: 'Today 10:05',
    run: BK_CAVITE_RUN,
    subNodes: SUB_NODES_BY_DEPT.bookkeeping,
    groupFrames: GROUP_FRAMES_BY_DEPT.bookkeeping,
    notes: 'Secondary sample task.'
  },
  {
    id: 'fs-marco',
    deptSlug: 'financial-statements',
    title: 'Q3 PFRS for SMEs FS pack for Harbourline',
    customer: 'Marco Santos',
    summary: 'TB tied at ₱7,394,000 DR = CR. Assets ₱4,478,000 = L + E. Flags 3 variances over 15%.',
    status: 'waiting',
    isPrimary: true,
    badgeLabel: 'Needs you',
    startedLabel: '34 min ago',
    run: FS_RUN,
    subNodes: SUB_NODES_BY_DEPT['financial-statements'],
    groupFrames: GROUP_FRAMES_BY_DEPT['financial-statements'],
    notes: 'Backed by financial-statements.json.'
  },
  {
    id: 'fs-southgate',
    deptSlug: 'financial-statements',
    title: 'Q2 PFRS FS pack for Southgate Packaging',
    customer: 'Grace Lim',
    summary: 'TB tied at ₱5,120,000 DR = CR. Zero variance flags over 15%. Draft approved.',
    status: 'approved',
    isPrimary: false,
    badgeLabel: 'Approved',
    startedLabel: 'Today 10:40',
    run: FS_SOUTHGATE_RUN,
    subNodes: SUB_NODES_BY_DEPT['financial-statements'],
    groupFrames: GROUP_FRAMES_BY_DEPT['financial-statements'],
    notes: 'Secondary sample task.'
  },
  {
    id: 'adv-marco',
    deptSlug: 'advisory',
    title: 'BIR deadline & EAR reply for Harbourline',
    customer: 'Marco Santos',
    summary: 'Explains RR 10-2002 cap, rolls Q3 BIR deadlines to weekdays, proposes Oct 9 call.',
    status: 'waiting',
    isPrimary: true,
    badgeLabel: 'Needs you',
    startedLabel: '41 min ago',
    run: ADVISORY_RUN,
    subNodes: SUB_NODES_BY_DEPT.advisory,
    groupFrames: GROUP_FRAMES_BY_DEPT.advisory,
    notes: 'Backed by advisory.json.'
  },
  {
    id: 'close-harbourline',
    deptSlug: 'period-close',
    title: 'Quarter-end close: WTax, 2550Q, 1702Q & FS',
    customer: 'Marco Santos',
    summary: 'Computes 1601-C (₱7,800), 1601-EQ (₱19,000), 1601-FQ (₱10,000), 2550Q (₱156,000), 1702Q (₱52,600 net), and Q3 Interim FS.',
    status: 'waiting',
    isPrimary: true,
    badgeLabel: 'Needs you',
    startedLabel: '5 min ago',
    run: PERIOD_CLOSE_RUN,
    subNodes: SUB_NODES_BY_DEPT['period-close'],
    groupFrames: GROUP_FRAMES_BY_DEPT['period-close'],
    notes: 'Backed by period-close.json and standalone period-end-close.json.'
  },
  {
    id: 'close-bayview',
    deptSlug: 'period-close',
    title: 'Q1 close: Bayview Trading Corp.',
    customer: 'Bayview Trading Corp.',
    summary: 'Q1 2026 close approved matching Client Index af-cli-3: DR = CR = ₱2,323,600, Assets = L + E = ₱1,451,000.',
    status: 'approved',
    isPrimary: false,
    badgeLabel: 'Approved',
    startedLabel: 'Today 08:30',
    run: {
      ...PERIOD_CLOSE_RUN,
      title: 'Q1 close: Bayview Trading Corp.',
      approve: 'Approve Q1 close pack',
      request: {
        name: 'Bayview Trading Corp. (Q1 2026)',
        message: 'Q1 2026 Period_Status set to Ready_for_Close via Client_Workbook_Template_FY2026.xlsx.'
      },
      steps: [
        {
          from: 'client',
          to: 'completeness-gate',
          title: 'Q1 Period_Status = Ready_for_Close received',
          detail: 'Reads Client_Workbook_Template_FY2026.xlsx for Bayview Trading Corp. (VAT Corp · MSME 20%).',
          status: 'done',
          at: 0
        },
        {
          from: 'completeness-gate',
          to: 'wtax-engine',
          title: 'Completeness gate passed',
          detail: 'Verified TIN format, bank recon complete, and Trial Balance tied DR = CR = ₱2,323,600.',
          status: 'done',
          at: 6,
          checks: [{ label: 'Trial Balance DR = CR = ₱2,323,600 (₱0 variance)', ok: true }]
        },
        {
          from: 'wtax-engine',
          to: 'vat-pct-engine',
          title: 'Q1 WTax forms compiled',
          detail: 'Built 1601-C Compensation WTax, 1601-EQ + QAP (issued 2307s), and 1601-FQ Final WT.',
          status: 'done',
          at: 14,
          checks: [{ label: '1601-C / 1601-EQ / 1601-FQ reconciled', ok: true }]
        },
        {
          from: 'vat-pct-engine',
          to: 'itr-engine',
          title: 'Q1 2550Q + SLSP computed',
          detail: 'EOPT RA 11976 VAT Sales Invoices verified; 2550Q + SLSP ready for review.',
          status: 'done',
          at: 23,
          checks: [{ label: '2550Q + SLSP tied to Sales_Ledger', ok: true }]
        },
        {
          from: 'itr-engine',
          to: 'close-reconciler',
          title: 'Q1 1702Q computed',
          detail: 'CREATE Act 20% MSME RCIT vs 2% MCIT verified with received Form 2307 CWT credits applied.',
          status: 'done',
          at: 33,
          checks: [{ label: '1702Q RCIT vs MCIT verified', ok: true }]
        },
        {
          from: 'close-reconciler',
          to: 'partner',
          title: 'BIR-to-FS tie-out passed',
          detail: 'Assets ₱1,451,000 = Liabilities + Equity ₱1,451,000 (₱0.00 diff).',
          status: 'waiting',
          at: 42,
          checks: [{ label: 'A = L + E = ₱1,451,000 verified', ok: true }]
        },
        {
          from: 'partner',
          to: 'gmail',
          title: 'Draft saved for Bayview Trading',
          detail: 'Saved Gmail draft and ClickUp filing checklist. Nothing auto-filed with BIR.',
          status: 'done'
        }
      ],
      reply: {
        subject: 'Q1 2026 Period-End Close: Bayview Trading Corp.',
        body: 'Bayview Trading Corp. Q1 2026 close approved: DR = CR = ₱2,323,600.00, Assets = L + E = ₱1,451,000.00. All WTax, 2550Q, and 1702Q schedules tied out. Sample draft only.'
      }
    },
    subNodes: SUB_NODES_BY_DEPT['period-close'],
    groupFrames: GROUP_FRAMES_BY_DEPT['period-close'],
    notes: 'Dedicated Bayview Trading Corp. Q1 close matching af-cli-3.'
  },
  {
    id: 'close-manila-nonvat',
    deptSlug: 'period-close',
    title: 'Non-VAT Q3 close: 2551Q, 1601-C & 1701Q',
    customer: 'Elena Reyes',
    summary: 'Manila Bean Coffee Studio Non-VAT close: 2551Q 3% (₱13,500), 1601-C Comp WTax, and 1701Q 8% vs Graduated OSD + ₱3M VAT threshold check.',
    status: 'approved',
    isPrimary: false,
    badgeLabel: 'Pack Ready',
    startedLabel: '18 min ago',
    run: {
      ...PERIOD_CLOSE_RUN,
      title: 'Non-VAT Q3 close: 2551Q, 1601-C & 1701Q',
      approve: 'Approve Non-VAT close pack',
      request: {
        name: 'Elena Reyes (Manila Bean Coffee Studio)',
        message: 'Q3 2026 Non-VAT Period_Status set to Ready_for_Close. Compute 2551Q 3% Percentage Tax, 1601-C Comp WTax, and 1701Q with ₱3M VAT threshold check.'
      },
      steps: [
        {
          from: 'client',
          to: 'completeness-gate',
          title: 'Non-VAT Period_Status received',
          detail: 'Triggers standardized Google Sheets workbook close for Manila Bean Coffee Studio.',
          status: 'done',
          at: 0
        },
        {
          from: 'completeness-gate',
          to: 'wtax-engine',
          title: 'Completeness gate passed',
          detail: 'Verified TIN 412-558-901-000, bank recon complete, and Non-VAT sales logged.',
          status: 'done',
          at: 6,
          checks: [{ label: 'Period_Status = Ready_for_Close and TIN valid', ok: true }]
        },
        {
          from: 'wtax-engine',
          to: 'vat-pct-engine',
          title: 'Compensation WTax (1601-C) compiled',
          detail: 'Computed monthly 1601-C remittances from Payroll_Comp tab.',
          status: 'done',
          at: 14,
          checks: [{ label: '1601-C matches Payroll_Comp totals', ok: true }]
        },
        {
          from: 'vat-pct-engine',
          to: 'itr-engine',
          title: '2551Q 3% Percentage Tax computed',
          detail: 'Applied 3% Percentage Tax on ₱450,000 quarterly gross sales = ₱13,500 due. Below ₱3,000,000 annual VAT registration threshold.',
          status: 'done',
          at: 24,
          checks: [
            { label: '2551Q 3% Percentage Tax = ₱13,500', ok: true },
            { label: 'Under ₱3,000,000 VAT registration threshold', ok: true }
          ]
        },
        {
          from: 'itr-engine',
          to: 'close-reconciler',
          title: '1701Q regime check completed',
          detail: 'Verified 8% flat (₱124,000) vs Graduated OSD + 3% 2551Q (₱226,500) comparison for Manila Bean Coffee Studio.',
          status: 'done',
          at: 34,
          checks: [{ label: '1701Q computation tied to Sales_Ledger', ok: true }]
        },
        {
          from: 'close-reconciler',
          to: 'partner',
          title: 'Non-VAT BIR-to-FS tie-out passed',
          detail: 'All figures tied to simplified PFRS statement totals; awaiting Partner approval.',
          status: 'waiting',
          at: 44,
          checks: [{ label: '2551Q sales match Income Statement Revenue', ok: true }]
        },
        {
          from: 'partner',
          to: 'gmail',
          title: 'Draft saved for Elena Reyes',
          detail: 'Saved Gmail draft and ClickUp filing reminder. Nothing auto-filed with BIR.',
          status: 'done'
        }
      ],
      reply: {
        subject: 'Q3 2026 Non-VAT Close: 2551Q (3%), 1601-C & 1701Q',
        body: 'Hi Elena, your Q3 2026 Non-VAT close is ready: 2551Q 3% Percentage Tax is ₱13,500.00 on ₱450,000.00 gross sales (below the ₱3,000,000.00 VAT threshold), plus 1601-C and 1701Q schedules. Sample draft only.'
      }
    },
    subNodes: SUB_NODES_BY_DEPT['period-close'],
    groupFrames: GROUP_FRAMES_BY_DEPT['period-close'],
    notes: 'Non-VAT 2551Q + 1701Q secondary close run.'
  },
  {
    id: 'close-annual-fy',
    deptSlug: 'period-close',
    title: 'Year-end close: 1604-C/E/F, 1702-RT & AFS',
    customer: 'Marco Santos',
    summary: 'Compiles FY 2026 alphalists (1604-C/2316, 1604-E, 1604-F), Annual ITR 1702-RT, PFRS AFS, Notes 1-11, SMR & Draft Audit Report.',
    status: 'approved',
    isPrimary: false,
    badgeLabel: 'Year-End Ready',
    startedLabel: 'Today 10:15',
    run: {
      ...PERIOD_CLOSE_RUN,
      title: 'Year-end close: 1604-C/E/F, 1702-RT & AFS',
      approve: 'Approve year-end close pack',
      request: {
        name: 'Marco Santos (Harbourline Roasters Inc.)',
        message: 'FY 2026 year-end close triggered. Compile annual 1604-C/2316, 1604-E, 1604-F alphalists, 1702-RT Annual ITR, AFS, Notes 1-11, SMR, and Draft Audit Report.'
      },
      steps: [
        {
          from: 'client',
          to: 'completeness-gate',
          title: 'FY 2026 Annual Close triggered',
          detail: 'Pulls all 4 quarters (Q1-Q4) of Trial Balance, Payroll_Comp, Purchases_Expenses, and Final_WT_Ledger.',
          status: 'done',
          at: 0
        },
        {
          from: 'completeness-gate',
          to: 'wtax-engine',
          title: 'Annual completeness gate passed',
          detail: 'Verified full-year bank recon, employee/payee TINs, and annual Trial Balance DR = CR = ₱24,620,000.',
          status: 'done',
          at: 7,
          checks: [
            { label: 'All 4 quarters reconciled and bank tied', ok: true },
            { label: 'Annual TB DR = CR = ₱24,620,000 (₱0 variance)', ok: true }
          ]
        },
        {
          from: 'wtax-engine',
          to: 'vat-pct-engine',
          title: 'Annual alphalists 1604-C/2316, 1604-E & 1604-F built',
          detail: 'Annualizes Compensation WTax (1604-C + BIR Form 2316), Supplier EWT (1604-E + issued 2307s), and Final WT (1604-F).',
          status: 'done',
          at: 17,
          checks: [
            { label: '1604-C & Form 2316 match 12x 1601-C filings', ok: true },
            { label: '1604-E & 1604-F match Q1-Q4 remittances', ok: true }
          ]
        },
        {
          from: 'vat-pct-engine',
          to: 'itr-engine',
          title: 'Q1-Q4 2550Q + SLSP annual rollup verified',
          detail: 'Reconciles full-year 12% Output VAT on ₱12,480,000 revenue against SLSP and EOPT-valid Input VAT.',
          status: 'done',
          at: 28,
          checks: [{ label: '4x 2550Q sales match Annual FS Revenue (₱12,480,000)', ok: true }]
        },
        {
          from: 'itr-engine',
          to: 'close-reconciler',
          title: 'Annual ITR 1702-RT computed',
          detail: 'Applies full-year RR 10-2002 EAR cap, CREATE Act 20% MSME RCIT vs 2% MCIT, and received Form 2307 CWT credits (SAWT).',
          status: 'done',
          at: 39,
          checks: [{ label: '1702-RT ties to Q1-Q3 1702Q payments & SAWT', ok: true }]
        },
        {
          from: 'close-reconciler',
          to: 'partner',
          title: 'Annual AFS, SMR & Draft Audit Report tied out',
          detail: 'SFP (A = L + E = ₱6,840,000), SCI (Net Income ₱1,180,000), Notes 1-11, SMR, and Draft Audit Report marked DRAFT_FOR_EXTERNAL_AUDITOR_CPA_REVIEW.',
          status: 'waiting',
          at: 50,
          checks: [
            { label: 'Annual alphalists & 1702-RT tie to Audited FS', ok: true },
            { label: 'Audit Report marked draft awaiting External Auditor CPA', ok: true }
          ]
        },
        {
          from: 'partner',
          to: 'gmail',
          title: 'Year-end transmittal draft saved',
          detail: 'Saved Gmail draft and ClickUp annual filing checklist for External Auditor CPA review. Nothing auto-filed.',
          status: 'done'
        }
      ],
      reply: {
        subject: 'FY 2026 Year-End Close: 1604-C/2316, 1604-E, 1604-F, 1702-RT & AFS',
        body: 'Hi Marco, your sample FY 2026 year-end close pack compiles 1604-C + Form 2316, 1604-E, 1604-F, 1702-RT, Annual PFRS FS (TB ₱24,620,000; Revenue ₱12,480,000; Assets ₱6,840,000; NI ₱1,180,000), Notes 1-11, SMR, and Draft Audit Report (DRAFT_FOR_EXTERNAL_AUDITOR_CPA_REVIEW). Requires licensed External Auditor CPA signature before BIR/SEC filing.'
      }
    },
    subNodes: SUB_NODES_BY_DEPT['period-close'],
    groupFrames: GROUP_FRAMES_BY_DEPT['period-close'],
    notes: 'Dedicated FY 2026 year-end annualization and 1702-RT close run.'
  },
  {
    id: 'fs-annual-afs',
    deptSlug: 'financial-statements',
    title: 'FY 2026 Audited FS, Notes 1-11 & Audit Report',
    customer: 'Marco Santos',
    summary: 'Full-year TB (₱24,620,000) builds SFP/SCI/SCF/SCE, Notes 1-11, SMR, and Draft Audit Report for External Auditor CPA sign-off.',
    status: 'approved',
    isPrimary: false,
    badgeLabel: 'Draft Ready',
    startedLabel: 'Today 11:00',
    run: {
      ...FS_RUN,
      title: 'FY 2026 Audited FS, Notes 1-11 & Audit Report',
      approve: 'Approve AFS draft pack',
      request: {
        name: 'Harbourline Roasters Inc. (FY 2026)',
        message: 'Sample annual close pack under PFRS for SMEs and PSA with Notes to FS (1-11), SMR, and Draft Independent Auditor\'s Report.'
      },
      steps: [
        {
          from: 'trial_balance',
          to: 'tb_tieout',
          title: 'Full-year trial balance loaded',
          detail: 'Reads all 19 accounts alongside Q1 to Q4 BIR return totals and prior-year FY 2025 balances.',
          status: 'done',
          at: 0
        },
        {
          from: 'tb_tieout',
          to: 'bs_variance',
          title: 'Annual trial balance tied out peso-for-peso',
          detail: 'Confirms DR = CR at ₱24,620,000 with zero variance across FY 2026 (full-year revenue ₱12,480,000).',
          status: 'done',
          at: 3
        },
        {
          from: 'bs_variance',
          to: 'fs_pack',
          title: 'A = L + E and Audited FS threshold verified',
          detail: 'Assets ₱6,840,000 = Liabilities ₱2,190,000 + Equity ₱4,650,000. Full-year net income ₱1,180,000 (9.5%). Corporation requires Audited FS under NIRC Sec. 232 / SEC SRC Rule 68.',
          status: 'done',
          at: 4
        },
        {
          from: 'fs_pack',
          to: 'commentary',
          title: '4 Statements, Notes 1-11, SMR & Draft Audit Report built',
          detail: 'Assembles Annual SFP, SCI, SCF, SCE, structured Notes 1-11 (incl. RR 10-2002 EAR & CREATE Act), SMR, and unqualified Draft Independent Auditor\'s Report.',
          status: 'done',
          at: 6
        },
        {
          from: 'commentary',
          to: 'partner',
          title: 'Managing Partner & External Auditor CPA gate',
          detail: 'Draft strictly marked DRAFT_FOR_EXTERNAL_AUDITOR_CPA_REVIEW. Requires licensed PRC/BOA-accredited External Auditor CPA signature before BIR or SEC filing.',
          status: 'waiting',
          at: 42,
          checks: [
            { label: 'Notes 1-11 tie peso-for-peso to annual statements', ok: true },
            { label: 'Audit Report marked draft awaiting CPA signature', ok: true }
          ]
        },
        {
          from: 'partner',
          to: 'gmail',
          title: 'AFS transmittal saved as Gmail draft',
          detail: 'Saved to marco@example.com for External Auditor CPA review. Not signed or filed with BIR or SEC.',
          status: 'done'
        }
      ],
      reply: {
        subject: 'FY 2026 Audited FS, Notes 1-11 & Draft Audit Report',
        body: 'Hi Marco, your FY 2026 PFRS for SMEs Audited FS draft pack (TB ₱24,620,000 DR = CR; Revenue ₱12,480,000; Assets ₱6,840,000; Net Income ₱1,180,000) includes SFP, SCI, SCF, SCE, Notes to FS (1-11), SMR, and Draft Independent Auditor\'s Report. Requires licensed External Auditor CPA signature before BIR or SEC filing. Sample draft only.'
      }
    },
    subNodes: SUB_NODES_BY_DEPT['financial-statements'],
    groupFrames: GROUP_FRAMES_BY_DEPT['financial-statements'],
    notes: 'Showcases Annual Audited FS, Notes to FS & Draft Audit Report.'
  },
  {
    id: 'adv-consultant',
    deptSlug: 'advisory',
    title: 'AI Tax Consultant: 2551Q vs 8% Flat Review',
    customer: 'Elena Reyes',
    summary: 'Deterministic comparison of 8% flat (₱124,000) vs. Graduated + 40% OSD + 3% 2551Q (₱226,500) for Manila Bean Coffee Studio.',
    status: 'approved',
    isPrimary: false,
    badgeLabel: 'Reviewed',
    startedLabel: 'Today 11:30',
    run: {
      ...ADVISORY_RUN,
      title: 'AI Tax Consultant: 2551Q vs 8% Flat Review',
      approve: 'Approve consultant reply',
      request: {
        name: 'Elena Reyes (Manila Bean Coffee Studio)',
        message: 'Sample: On ₱1,800,000 annual gross sales, should we stay on 8% flat or switch to Graduated + 3% Percentage Tax (2551Q)?'
      },
      steps: [
        {
          from: 'client',
          to: 'advisory-drafter',
          title: 'Elena submits tax regime comparison query',
          detail: 'Client profile indicates non-VAT individual below the ₱3,000,000 VAT threshold.',
          status: 'done',
          at: 0
        },
        {
          from: 'advisory-drafter',
          to: 'scheduler',
          title: 'AI Tax Consultant cites verified regime math',
          detail: 'Compares 8% flat (₱124,000) vs Graduated + 40% OSD + 3% 2551Q (₱226,500) from deterministic rules.',
          status: 'done',
          at: 29,
          checks: [{ label: 'Zero invented tax rates or BIR audit guarantees', ok: true }]
        },
        {
          from: 'scheduler',
          to: 'query-summary',
          title: '2551Q and 1701Q deadlines rolled to weekdays',
          detail: 'Schedules optional Q3 regime review call and logs 1601-C monthly payroll reminder.',
          status: 'done',
          at: 30
        },
        {
          from: 'query-summary',
          to: 'partner',
          title: 'Managing Partner sign-off requested',
          detail: 'Includes disclaimer that formal BIR tax election requires Managing Partner approval.',
          status: 'waiting',
          at: 48,
          checks: [{ label: 'Partner sign-off disclaimer included', ok: true }]
        },
        {
          from: 'partner',
          to: 'gmail',
          title: 'Consultant draft saved in Gmail',
          detail: 'Saved for elena@example.com in Gmail drafts. Sample draft only.',
          status: 'done'
        }
      ],
      reply: {
        subject: 'Tax Regime Comparison: 8% Flat vs. 2551Q & Graduated Rates',
        body: 'Hi Elena, on ₱1,800,000 annual gross sales (below the ₱3,000,000 VAT threshold): 8% flat = (₱1,800,000 - ₱250,000) × 8% = ₱124,000 total vs Graduated + 40% OSD + 3% 2551Q = ₱172,500 income tax + ₱54,000 2551Q = ₱226,500. Illustrative computation pending Managing Partner sign-off. Sample draft only.'
      }
    },
    subNodes: SUB_NODES_BY_DEPT.advisory,
    groupFrames: GROUP_FRAMES_BY_DEPT.advisory,
    notes: 'Showcases deterministic AI Tax Consultant.'
  },
  {
    id: 'adv-southgate',
    deptSlug: 'advisory',
    title: 'EWT deadline reply for Southgate Packaging',
    customer: 'Grace Lim',
    summary: 'Confirms 1601-EQ (Nov 2) and 0619-E (Nov 10) weekday filing dates.',
    status: 'done',
    isPrimary: false,
    badgeLabel: 'Answered',
    startedLabel: 'Today 11:15',
    run: ADV_SOUTHGATE_RUN,
    subNodes: SUB_NODES_BY_DEPT.advisory,
    groupFrames: GROUP_FRAMES_BY_DEPT.advisory,
    notes: 'Secondary sample task.'
  }
]

const APPROVAL_TASK_IDS = ['onb-marco', 'bk-marco', 'fs-marco', 'tax-marco', 'close-harbourline', 'adv-marco'] as const

const INITIAL_APPROVED_IDS = [
  'onb-manila',
  'bk-cavite',
  'fs-southgate',
  'fs-annual-afs',
  'tax-cavite',
  'close-bayview',
  'close-manila-nonvat',
  'close-annual-fy',
  'adv-consultant',
  'adv-southgate'
] as const

const INITIAL_SETTINGS: DashboardSettings = {
  companyName: 'Alder & Finch Accounting',
  language: 'English (PH)',
  workingDays: 'Monday to Friday (PHT)',
  slackAlerts: true,
  emailSummary: false,
  quietHours: true,
  paidModels: false,
  creativity: 0.15,
  retryOnce: true,
  maxSendBacks: '2 times, then ask Partner',
  waitDays: '2 business days'
}

const INITIAL_CHAT_THREADS: ChatThread[] = [
  {
    id: 'marco-tax',
    customer: 'Marco Santos',
    preview: 'Can we deduct 100% of our ₱85,000 client meals?',
    time: '2m',
    statusLabel: 'Needs you',
    statusTone: 'w',
    deptSlug: 'taxation',
    canvasId: 'tax-marco',
    channel: 'Email',
    handledBy: 'Tax memo writer',
    avatarColor: '#f4cbbd',
    linkedApprovalId: 'tax-marco',
    messages: [
      {
        sender: 'Marco',
        text: 'We spent ₱85,000 on client meals in Q3 and want to deduct 100% plus claim 12% input VAT on ₱40,000 of non-VAT receipts.',
        fromCustomer: true
      },
      {
        sender: 'Tax memo writer',
        text: 'BIR rule check sent draft 1 back: RR 10-2002 caps EAR at 0.50% (₱16,000 max, ₱69,000 disallowed) and EOPT disallows ₱4,800 input VAT. Draft 2 waits for Partner review.',
        fromCustomer: false
      }
    ]
  },
  {
    id: 'marco-onb',
    customer: 'Marco Santos',
    preview: 'Please send our bookkeeping & BIR fee proposal.',
    time: '12m',
    statusLabel: 'Needs you',
    statusTone: 'w',
    deptSlug: 'onboarding',
    canvasId: 'onb-marco',
    channel: 'Web form',
    handledBy: 'Proposal writer',
    avatarColor: '#cbd2dc',
    linkedApprovalId: 'onb-marco',
    messages: [
      {
        sender: 'Marco',
        text: 'Harbourline Roasters Inc. (sample TIN 009-482-115-000) needs bookkeeping, quarterly BIR tax filings, and PFRS for SMEs FS setup.',
        fromCustomer: true
      },
      {
        sender: 'Proposal writer',
        text: 'TIN, conflict, and 4 KYC docs passed. Proposal ready: ₱90,000 subtotal + ₱10,800 12% VAT = ₱100,800 gross (₱50,400 retainer). Waiting for Partner.',
        fromCustomer: false
      }
    ]
  },
  {
    id: 'marco-bk',
    customer: 'Marco Santos',
    preview: 'Uploaded September bills to Google Drive.',
    time: '22m',
    statusLabel: 'Needs you',
    statusTone: 'k',
    deptSlug: 'bookkeeping',
    canvasId: 'bk-marco',
    channel: 'Google Drive',
    handledBy: 'Coding & receipt notes',
    avatarColor: '#d1fae5',
    linkedApprovalId: 'bk-marco',
    messages: [
      {
        sender: 'Marco',
        text: 'We uploaded 5 vendor bills for Q3 September close into our shared folder.',
        fromCustomer: true
      },
      {
        sender: 'Coding & receipt notes',
        text: 'Held back duplicate SI-8820 (₱44,800), disallowed ₱4,800 input VAT on NVR-0218, and balanced DR = CR at ₱488,000. Waiting for Partner.',
        fromCustomer: false
      }
    ]
  },
  {
    id: 'marco-fs',
    customer: 'Marco Santos',
    preview: 'Is our Q3 PFRS for SMEs FS pack ready?',
    time: '34m',
    statusLabel: 'Needs you',
    statusTone: 'k',
    deptSlug: 'financial-statements',
    canvasId: 'fs-marco',
    channel: 'Email',
    handledBy: 'FS, Notes & Audit drafter',
    avatarColor: '#fceee8',
    linkedApprovalId: 'fs-marco',
    messages: [
      {
        sender: 'Marco',
        text: 'Could you share our Q3 2026 balance sheet, income statement, Notes to FS, and draft Audit Report?',
        fromCustomer: true
      },
      {
        sender: 'FS, Notes & Audit drafter',
        text: 'Trial balance tied at ₱7,394,000 DR = CR. Q3 Interim SFP, SCI, SCF, SCE, and Selected Notes (1-11) assembled for Partner review. Annual Audited FS & SMR apply at year-end.',
        fromCustomer: false
      }
    ]
  },
  {
    id: 'marco-adv',
    customer: 'Marco Santos',
    preview: 'Confirm our Q3 BIR deadlines and a review call.',
    time: '41m',
    statusLabel: 'Needs you',
    statusTone: 'w',
    deptSlug: 'advisory',
    canvasId: 'adv-marco',
    channel: 'Slack',
    handledBy: 'AI Tax Consultant',
    avatarColor: '#e2e8f0',
    linkedApprovalId: 'adv-marco',
    messages: [
      {
        sender: 'Marco',
        text: 'Can you confirm our 2550Q, 1601-EQ, and 1702Q due dates and book a quick review call?',
        fromCustomer: true
      },
      {
        sender: 'AI Tax Consultant',
        text: 'Proposed Friday Oct 9 (10:00 AM PHT) and business-day BIR dates: 2550Q Oct 26, 1601-EQ Nov 2, 0619-E Nov 10, 1702Q Dec 1 (rolled off Bonifacio Day, Mon Nov 30).',
        fromCustomer: false
      }
    ]
  },
  {
    id: 'elena-consult',
    customer: 'Elena Reyes',
    preview: 'Should we elect 8% flat or stay on 3% 2551Q?',
    time: '1h',
    statusLabel: 'Reviewed',
    statusTone: 'g',
    deptSlug: 'advisory',
    canvasId: 'adv-consultant',
    channel: 'Email',
    handledBy: 'AI Tax Consultant',
    avatarColor: '#fef0cd',
    messages: [
      {
        sender: 'Elena',
        text: 'Our annual sales are around ₱1,800,000. Should we stay non-VAT on 2551Q (3%) or elect 8% flat income tax? Also check our 1601-C.',
        fromCustomer: true
      },
      {
        sender: 'AI Tax Consultant',
        text: 'Illustrative check: 8% flat = (₱1.8M - ₱250k) × 8% = ₱124,000 vs Graduated + 40% OSD + 3% 2551Q = ₱226,500. Below the ₱3,000,000 VAT threshold. Pending Partner sign-off.',
        fromCustomer: false
      }
    ]
  },
  {
    id: 'bayview-close',
    customer: 'Bayview Trading Corp.',
    preview: 'Q1 Ready_for_Close: generate WTax, 2550Q, 1702Q & FS',
    time: '5m',
    statusLabel: 'Approved',
    statusTone: 'g',
    deptSlug: 'period-close',
    canvasId: 'close-bayview',
    channel: 'Email',
    handledBy: 'Cross-form BIR-to-FS tie-out',
    avatarColor: '#d1fae5',
    messages: [
      {
        sender: 'Bayview',
        text: 'We flipped Period_Status to Ready_for_Close for Q1 2026. Please compute 1601-C, 1601-EQ, 1601-FQ, 2550Q VAT, 1702Q ITR, and tie out against PFRS FS.',
        fromCustomer: true
      },
      {
        sender: 'Cross-form BIR-to-FS tie-out',
        text: 'Q1 2026 close approved: DR = CR = ₱2,323,600 and A = L + E = ₱1,451,000 (₱0.00 variance). Gmail draft and ClickUp filing checklist ready.',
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
    id: 'afa-q1',
    column: 'q',
    title: 'Pull Q4 vendor bills from QBO (read-only) for Manila Bean',
    roleName: 'Duplicate bill check',
    deptSlug: 'bookkeeping',
    canvasId: 'bk-cavite',
    meta: 'Starts 2:00 PM'
  },
  {
    id: 'afa-q2',
    column: 'q',
    title: 'Prepare BIR Form 0619-E schedule for Southgate',
    roleName: 'BIR tax & EAR check',
    deptSlug: 'taxation',
    canvasId: 'tax-cavite',
    meta: 'Starts 3:00 PM'
  },
  {
    id: 'afa-q3',
    column: 'q',
    title: 'Draft November BIR calendar reminder batch',
    roleName: 'Filing & review scheduler',
    deptSlug: 'advisory',
    canvasId: 'adv-southgate',
    meta: 'Starts 4:15 PM'
  },
  {
    id: 'afa-q4',
    column: 'q',
    title: 'Non-VAT close: 2551Q, 1601-C & 1701Q (Manila Bean)',
    roleName: 'VAT & % Tax (2550Q / 2551Q) engine',
    deptSlug: 'period-close',
    canvasId: 'close-manila-nonvat',
    meta: 'On Ready_for_Close'
  },
  {
    id: 'afa-q5',
    column: 'q',
    title: 'Map Form 2303 (COR) tax obligations into Masterlist',
    roleName: 'Conflict & KYC check',
    deptSlug: 'onboarding',
    canvasId: 'onb-marco',
    meta: 'Starts 4:45 PM'
  },
  {
    id: 'afa-w1',
    column: 'w',
    title: 'Compile Q3 Form 2307 support for Harbourline',
    roleName: 'Tax research',
    deptSlug: 'taxation',
    canvasId: 'tax-marco',
    meta: '70%',
    progress: 70
  },
  {
    id: 'afa-w2',
    column: 'w',
    title: 'Draft Notes to FS (1-11) & Audit Report cover note',
    roleName: 'FS, Notes & Audit drafter',
    deptSlug: 'financial-statements',
    canvasId: 'fs-annual-afs',
    meta: '82%',
    progress: 82
  },
  {
    id: 'afa-w3',
    column: 'w',
    title: 'Year-end 1604-C / 2316, 1604-E, 1604-F & 1702-RT rollup',
    roleName: 'Withholding Tax (WTax) engine',
    deptSlug: 'period-close',
    canvasId: 'close-annual-fy',
    meta: '64%',
    progress: 64
  },
  {
    id: 'afa-r1',
    column: 'r',
    title: 'RR 10-2002 EAR cap check on Harbourline meals',
    roleName: 'Tax claim checker',
    deptSlug: 'taxation',
    canvasId: 'tax-marco',
    meta: '2 min ago'
  },
  {
    id: 'afa-r2',
    column: 'r',
    title: 'SLSP vs. 2307 & EOPT RA 11976 Invoice scan (Q3)',
    roleName: 'EOPT VAT & ATC check',
    deptSlug: 'bookkeeping',
    canvasId: 'bk-marco',
    meta: '8 min ago'
  },
  {
    id: 'afa-r3',
    column: 'r',
    title: 'Draft Audit Report CPA sign-off gate & SMR check',
    roleName: 'BS & variance check',
    deptSlug: 'financial-statements',
    canvasId: 'fs-annual-afs',
    meta: '14 min ago'
  },
  {
    id: 'afa-n1',
    column: 'n',
    title: 'Q3 BIR tax pack (₱69,000 EAR disallowed)',
    roleName: 'Tax claim checker',
    deptSlug: 'taxation',
    canvasId: 'tax-marco',
    meta: 'Just now',
    approvalId: 'tax-marco'
  },
  {
    id: 'afa-n2',
    column: 'n',
    title: 'Engagement proposal for Harbourline (₱100,800)',
    roleName: 'Proposal writer',
    deptSlug: 'onboarding',
    canvasId: 'onb-marco',
    meta: '12 min ago',
    approvalId: 'onb-marco'
  },
  {
    id: 'afa-n3',
    column: 'n',
    title: 'September close log (duplicate SI-8820 held)',
    roleName: 'Coding & receipt notes',
    deptSlug: 'bookkeeping',
    canvasId: 'bk-marco',
    meta: '22 min ago',
    approvalId: 'bk-marco'
  },
  {
    id: 'afa-n4',
    column: 'n',
    title: 'Q3 Interim PFRS FS & Selected Notes (TB ₱7,394,000)',
    roleName: 'FS, Notes & Audit drafter',
    deptSlug: 'financial-statements',
    canvasId: 'fs-marco',
    meta: '34 min ago',
    approvalId: 'fs-marco'
  },
  {
    id: 'afa-n5',
    column: 'n',
    title: 'BIR deadline reply & Oct 9 review call',
    roleName: 'Client query summary',
    deptSlug: 'advisory',
    canvasId: 'adv-marco',
    meta: '41 min ago',
    approvalId: 'adv-marco'
  },
  {
    id: 'afa-n6',
    column: 'n',
    title: 'Q3 Close: 1601-C/EQ/FQ, 2550Q, 1702Q & Interim FS',
    roleName: 'Cross-form BIR-to-FS tie-out',
    deptSlug: 'period-close',
    canvasId: 'close-harbourline',
    meta: '5 min ago',
    approvalId: 'close-harbourline'
  },
  {
    id: 'afa-d1',
    column: 'd',
    title: 'Manila Bean onboarding proposal (₱87,360)',
    roleName: 'Proposal writer',
    deptSlug: 'onboarding',
    canvasId: 'onb-manila',
    meta: '09:15'
  },
  {
    id: 'afa-d2',
    column: 'd',
    title: 'Cavite Cold Brew Q2 2550Q (₱73,200 payable)',
    roleName: 'BIR tax & EAR check',
    deptSlug: 'taxation',
    canvasId: 'tax-cavite',
    meta: '09:30'
  },
  {
    id: 'afa-d3',
    column: 'd',
    title: 'Cavite Cold Brew August close (3 bills)',
    roleName: 'QBO ledger sync',
    deptSlug: 'bookkeeping',
    canvasId: 'bk-cavite',
    meta: '10:05'
  },
  {
    id: 'afa-d4',
    column: 'd',
    title: 'Southgate Q2 PFRS FS, Notes & Audit draft (₱5,120,000 TB)',
    roleName: 'PFRS FS & Notes builder',
    deptSlug: 'financial-statements',
    canvasId: 'fs-southgate',
    meta: '10:40'
  },
  {
    id: 'afa-d5',
    column: 'd',
    title: 'AI Tax Consultant: 8% flat vs. 3% 2551Q check (Manila Bean)',
    roleName: 'AI Tax Consultant',
    deptSlug: 'advisory',
    canvasId: 'adv-consultant',
    meta: '11:30'
  }
]

const BUSY_STRIPS: BusyStripItem[] = [
  { roleName: 'Tax memo writer', doing: 'Revising Q3 EAR cap', progress: 88, status: 'Needs you', tone: 'w', canvasId: 'tax-marco' },
  { roleName: 'BIR tax & EAR check', doing: '4 of 4 rules checked', progress: 100, status: 'Ready', tone: 'n', canvasId: 'tax-marco' },
  { roleName: 'Proposal writer', doing: '₱100,800 draft ready', progress: 92, status: 'Needs you', tone: 'w', canvasId: 'onb-marco' },
  { roleName: 'Duplicate bill check', doing: 'Held SI-8820', progress: 100, status: 'Ready', tone: 'n', canvasId: 'bk-marco' },
  { roleName: 'FS, Notes & Audit drafter', doing: 'Interim FS & Notes', progress: 90, status: 'Needs you', tone: 'w', canvasId: 'fs-marco' },
  { roleName: 'Cross-form BIR-to-FS tie-out', doing: 'WTax/VAT/1702Q tied', progress: 100, status: 'Needs you', tone: 'w', canvasId: 'close-harbourline' },
  { roleName: 'AI Tax Consultant', doing: '2551Q vs 8% checked', progress: 90, status: 'Needs you', tone: 'w', canvasId: 'adv-marco' }
]

const INITIAL_NOTIFICATIONS: NotificationItem[] = [
  {
    id: 'afa-note-tax',
    deptSlug: 'taxation',
    canvasId: 'tax-marco',
    kind: 'you',
    title: 'Q3 BIR tax pack for Harbourline Roasters',
    summary: 'Draft 2 applies ₱69,000 EAR disallowance and ₱4,800 disallowed input VAT. Waiting for Partner.',
    time: '2 min ago',
    approvalId: 'tax-marco'
  },
  {
    id: 'afa-note-onb',
    deptSlug: 'onboarding',
    canvasId: 'onb-marco',
    kind: 'you',
    title: 'Engagement proposal for Harbourline Roasters',
    summary: '₱100,800 gross total (incl. 12% VAT) with ₱50,400 retainer waiting for Partner.',
    time: '12 min ago',
    approvalId: 'onb-marco'
  },
  {
    id: 'afa-note-bk',
    deptSlug: 'bookkeeping',
    canvasId: 'bk-marco',
    kind: 'you',
    title: 'Q3 September close log for Harbourline',
    summary: '4 unique bills (₱488,000 DR = CR), 1 duplicate held. Waiting for Partner.',
    time: '22 min ago',
    approvalId: 'bk-marco'
  },
  {
    id: 'afa-note-fs',
    deptSlug: 'financial-statements',
    canvasId: 'fs-marco',
    kind: 'you',
    title: 'Q3 PFRS for SMEs FS pack for Harbourline',
    summary: 'Trial balance tied out at ₱7,394,000 with 3 >15% variances highlighted.',
    time: '34 min ago',
    approvalId: 'fs-marco'
  },
  {
    id: 'afa-note-close',
    deptSlug: 'period-close',
    canvasId: 'close-harbourline',
    kind: 'you',
    title: 'Q3 Period-End Close pack for Harbourline',
    summary: 'WTax (₱36,800), 2550Q (₱156,000), 1702Q (₱52,600 net) & Q3 Interim FS tied out. Waiting for Partner.',
    time: '5 min ago',
    approvalId: 'close-harbourline'
  },
  {
    id: 'afa-note-adv',
    deptSlug: 'advisory',
    canvasId: 'adv-marco',
    kind: 'you',
    title: 'BIR deadline & EAR reply for Harbourline',
    summary: 'Friday Oct 9 call proposed with 2550Q, 1601-EQ, 0619-E, and 1702Q (Dec 1) dates.',
    time: '41 min ago',
    approvalId: 'adv-marco'
  },
  {
    id: 'afa-note-check-ear',
    deptSlug: 'taxation',
    canvasId: 'tax-marco',
    kind: 'check',
    title: 'RR 10-2002 EAR excess caught & sent back',
    summary: '₱85,000 claimed vs ₱16,000 cap (0.50% of ₱3,200,000). ₱69,000 disallowed before review.',
    time: '4 min ago'
  },
  {
    id: 'afa-note-check-dup',
    deptSlug: 'bookkeeping',
    canvasId: 'bk-marco',
    kind: 'check',
    title: 'Duplicate vendor bill SI-8820 held back',
    summary: 'Metro Manila Power Inc. ₱44,800 matched posted BILL-2026-082 and was excluded.',
    time: '24 min ago'
  },
  {
    id: 'afa-note-news-cavite',
    deptSlug: 'taxation',
    canvasId: 'tax-cavite',
    kind: 'news',
    title: 'Cavite Cold Brew 2550Q passed first time',
    summary: 'Zero disallowances required across 6 validated VAT Sales Invoices.',
    time: '1 h ago'
  }
]

const KNOWLEDGE_SOURCES: KnowledgeSource[] = [
  {
    id: 'kb-bir-rules',
    name: 'BIR tax rules & rates',
    summary: 'RR 10-2002 EAR cap, EOPT RA 11976 VAT, and CREATE Act corporate tax rates',
    kind: 'sheet',
    usedBy: 'BIR tax & EAR check',
    lastRead: '2 min ago',
    previewColumns: ['Rule / Law', 'Rate / Cap', 'Applies to', 'Reference'],
    previewRows: [
      ['Output / Input VAT', '12%', 'VAT-registered sales & VAT Sales Invoices', 'EOPT Act (RA 11976)'],
      ['EAR cap (goods)', '0.50% of net sales', 'Harbourline: ₱16,000 max on ₱3,200,000', 'RR 10-2002'],
      ['EAR cap (services)', '1.00% of net revenue', 'Service-based domestic entities', 'RR 10-2002'],
      ['MSME RCIT', '20%', 'Net taxable income ≤ ₱5M & assets ≤ ₱100M', 'CREATE Act (RA 11534)'],
      ['Standard RCIT', '25%', 'Non-MSME domestic corporations', 'CREATE Act (RA 11534)'],
      ['MCIT (4th yr onward)', '2% of gross income', 'Compared against RCIT on 1702Q', 'CREATE Act (RA 11534)'],
      ['Percentage Tax (2551Q)', '3% of gross sales', 'Non-VAT taxpayers up to ₱3M annual sales', 'NIRC Sec. 116'],
      ['Compensation WT (1601-C)', 'Graduated table', 'Monthly remittance; annual 1604-C & 2316', 'TRAIN Law']
    ]
  },
  {
    id: 'kb-coa',
    name: 'Chart of Accounts (PFRS for SMEs)',
    summary: 'Harbourline Q3 2026 reconciled Trial Balance (DR = CR = ₱7,394,000; A = L + E = ₱4,478,000)',
    kind: 'sheet',
    usedBy: 'Trial balance tie-out',
    lastRead: '22 min ago',
    previewColumns: ['Code', 'Account Name', 'Type', 'Q3 Balance (₱)'],
    previewRows: [
      ['1010', 'Cash and Cash Equivalents', 'Asset', '₱1,420,000'],
      ['1110', 'Trade Receivables', 'Asset', '₱640,000'],
      ['1150', 'Creditable Input VAT (Sept batch)', 'Asset', '₱48,000'],
      ['1210', 'Coffee and Packaging Inventory', 'Asset', '₱520,000'],
      ['1510', 'Roasting Equipment (Net)', 'Asset', '₱1,850,000'],
      ['2010', 'Trade Payables', 'Liability', '₱480,000'],
      ['2100', 'WTax Payable - Comp (1601-C)', 'Liability', '₱7,800'],
      ['2110', 'WTax Payable - EWT (1601-EQ)', 'Liability', '₱19,000'],
      ['2120', 'WTax Payable - Final WT (1601-FQ)', 'Liability', '₱10,000'],
      ['2200', 'VAT Payable (2550Q net)', 'Liability', '₱156,000'],
      ['2300', 'Income Tax Payable (1702Q net)', 'Liability', '₱52,600'],
      ['4010', 'Sales of Roasted Coffee and Goods', 'Revenue', '₱3,200,000'],
      ['5010', 'Cost of Goods Sold (COGS)', 'Expense', '₱1,920,000'],
      ['6050', 'Meals and Entertainment (EAR)', 'Expense', '₱85,000']
    ]
  },
  {
    id: 'kb-atc',
    name: 'BIR ATC Withholding Table',
    summary: 'Alphanumeric Tax Codes for monthly 0619-E and quarterly 1601-EQ / QAP (issued Form 2307s)',
    kind: 'sheet',
    usedBy: 'EOPT VAT & ATC check',
    lastRead: '22 min ago',
    previewColumns: ['ATC', 'Income Payment Description', 'Sample Rate', 'Note'],
    previewRows: [
      ['WI010', 'Professional & management fees (individual)', '5%', 'Taxation Q3 sample (₱4,000 on ₱80,000)'],
      ['WC010', 'Professional fees (corporate payee)', '10%', 'Bookkeeping ATC reference'],
      ['WC100', 'Corporate rentals / lease of real properties', '5%', 'Bookkeeping Q3 lease check'],
      ['WC158', 'TWA local supplier of goods', '1%', 'Taxation Q3 sample (₱9,000 on ₱900,000)'],
      ['WC160', 'TWA supplier of services', '2%', 'Taxation Q3 sample (₱6,000 on ₱300,000)']
    ]
  },
  {
    id: 'kb-bir-calendar',
    name: 'BIR Tax Calendar (2026-Q3 & Q4 M1)',
    summary: 'Statutory filing due dates rolled forward off weekends and PH regular holidays',
    kind: 'sheet',
    usedBy: 'Filing & review scheduler',
    lastRead: '41 min ago',
    previewColumns: ['BIR Form', 'Description', 'Period / Rule', 'Rolled Due Date'],
    previewRows: [
      ['1601-C', 'Monthly Compensation WTax', 'Sept 2026 (10th day of mo.)', 'Mon, Oct 12, 2026'],
      ['2550Q', 'Quarterly 12% VAT Return + SLSP', 'Q3 2026 (25 days post-qtr)', 'Mon, Oct 26, 2026'],
      ['2551Q', 'Quarterly 3% Percentage Tax', 'Q3 2026 (25 days post-qtr)', 'Mon, Oct 26, 2026'],
      ['1601-EQ + QAP', 'Quarterly EWT Return & Alphalist', 'Q3 2026 (last day post-qtr)', 'Mon, Nov 2, 2026'],
      ['1601-FQ', 'Quarterly Final WTax Return', 'Q3 2026 (last day post-qtr)', 'Mon, Nov 2, 2026'],
      ['0619-E', 'Monthly EWT Remittance', '2026-Q4 M1 / Oct (10th day)', 'Tue, Nov 10, 2026'],
      ['1701Q', 'Quarterly Individual ITR (3rd Qtr)', 'Q3 2026 (45 days; rolled Sun)', 'Mon, Nov 16, 2026'],
      ['1702Q', 'Quarterly Corporate ITR (3rd Qtr)', 'Q3 2026 (rolled off Bonifacio Day Mon Nov 30)', 'Tue, Dec 1, 2026']
    ]
  },
  {
    id: 'kb-rate-card',
    name: 'Engagement Rate Card (12% VAT)',
    summary: 'Approved accounting, BIR tax compliance, and PFRS setup fees',
    kind: 'sheet',
    usedBy: 'Fee & VAT check',
    lastRead: '12 min ago',
    previewColumns: ['Service', 'VAT-Excl. Fee', 'Billing Cycle', 'Retainer'],
    previewRows: [
      ['Monthly Bookkeeping & AP/AR', '₱18,000', 'Monthly', '50% upfront'],
      ['Quarterly BIR Tax Compliance (2550Q, 1601-EQ, 1702Q)', '₱12,000', 'Quarterly', '50% upfront'],
      ['Annual PFRS for SMEs FS Setup', '₱24,000', 'One-time', '50% upfront'],
      ['Payroll & Statutory Compliance Add-On', '₱8,000', 'Monthly', '50% upfront']
    ]
  },
  {
    id: 'kb-pfrs-guide',
    name: 'PFRS for SMEs & Advisory Guide',
    summary: 'Firm guardrails for plain-English client memos and zero audit guarantees',
    kind: 'doc',
    usedBy: 'AI Tax Consultant',
    lastRead: '1 h ago',
    previewColumns: ['Standard', 'Required Practice', 'Guardrail'],
    previewRows: [
      ['PFRS for SMEs', 'Report in ₱ with balanced DR = CR and A = L + E', 'Flag >15% period moves'],
      ['EOPT Act (RA 11976)', 'Accept VAT Sales Invoices only for input VAT', 'Disallow non-VAT receipts'],
      ['BIR Disclaimer', 'Share calculations for Partner sign-off', 'No audit outcome guarantees']
    ]
  },
  {
    id: 'kb-notes-audit',
    name: 'Notes to FS & Audit Report Standards',
    summary: 'Structured Notes 1-11 disclosures, SMR, and Draft Audit Report (PSA / SEC Rule 68)',
    kind: 'doc',
    usedBy: 'FS, Notes & Audit drafter',
    lastRead: '18 min ago',
    previewColumns: ['Component', 'Requirement', 'Sign-Off Gate'],
    previewRows: [
      ['Notes to FS (1-11)', 'Corporate info, policies, balance disclosures, EAR & CREATE tax notes', 'Tied peso-for-peso to TB'],
      ['SMR', 'Statement of Management Responsibility for PFRS for SMEs FS', 'Not yet signed or filed'],
      ['Draft Audit Report', 'Unqualified or qualified opinion draft under PSA (mandatory > ₱3M / corp)', 'Requires External Auditor CPA']
    ]
  },
  {
    id: 'kb-period-close',
    name: 'Period-End Close Matrix (Record Once -> BIR + FS)',
    summary: 'Hybrid Tiered Close: Sheets templates (Firm_Masterlist_BIR_Rules.xlsx + Client_Workbook_Template_FY2026.xlsx) for SMEs, or read-only QBO/Xero for VAT & audited corps',
    kind: 'sheet',
    usedBy: 'Cross-form BIR-to-FS tie-out',
    lastRead: '10 min ago',
    previewColumns: ['Cycle / Tier', 'Trigger / Data Source', 'Auto-Generated Outputs'],
    previewRows: [
      ['Month-End', 'Ready_for_Close or 2nd business day', '1601-C, 0619-E & 0619-F (months 1-2 only)'],
      ['Quarter-End', 'Ready_for_Close or Apr/Jul/Oct/Jan 2', '2550Q/2551Q, 1601-EQ+QAP, 1601-FQ, 1701Q/1702Q, Interim FS'],
      ['Year-End', 'Annual close + prior balances', '1604-C/2316, 1604-E, 1702-RT/1701, AFS, Notes 1-11, SMR, Audit draft'],
      ['Hybrid Sourcing', 'Sheets tabs (SME) or QBO/Xero read-only (Corp)', 'Clients_Registry, Sales_Ledger, Purchases_Expenses, Payroll_Comp, Final_WT_Ledger, Opening_TB_Adjustments, Period_Status']
    ]
  }
]

const PROMPTS: PromptRecord[] = [
  {
    id: 'afa-prompt-lead',
    roleName: 'Engagement planner',
    deptSlug: 'onboarding',
    icon: 'clipboard',
    instructions: 'You read a new Philippine client onboarding request and list required KYC checks and deliverables.',
    inputs: ['Onboarding intake form', 'KYC document checklist'],
    guardrail: 'Never quote fees or reply directly to a prospective client.'
  },
  {
    id: 'afa-prompt-proposal',
    roleName: 'Proposal writer',
    deptSlug: 'onboarding',
    icon: 'pen',
    instructions: 'You draft a plain-English Philippine accounting proposal using only verified 12% VAT fee schedule rows.',
    inputs: ['Engagement scope', '12% VAT fee schedule', 'KYC pass status'],
    guardrail: 'Never alter Peso totals or send proposals without Managing Partner approval.'
  },
  {
    id: 'afa-prompt-coding',
    roleName: 'Coding & receipt notes',
    deptSlug: 'bookkeeping',
    icon: 'file',
    instructions: 'You summarize monthly QBO vendor bills, held duplicates, EOPT disallowed input VAT, and ATC EWT codes.',
    inputs: ['Duplicate check output', 'EOPT VAT & ATC output', 'DR = CR preview'],
    guardrail: 'Keep QuickBooks Online read-only and cite exact Peso figures only.'
  },
  {
    id: 'afa-prompt-fs',
    roleName: 'FS, Notes & Audit drafter',
    deptSlug: 'financial-statements',
    icon: 'file',
    instructions: 'You write plain-English PFRS for SMEs executive commentary, Notes to FS (1-11) highlights, and Draft Audit Report transmittal notes.',
    inputs: ['Trial balance tie-out', 'PFRS FS & Notes pack', 'Draft Audit Report status', 'Variance flags'],
    guardrail: 'Every Peso amount must tie to the FS pack and never claim the Audit Report is signed or filed.'
  },
  {
    id: 'afa-prompt-tax-lead',
    roleName: 'Tax planner',
    deptSlug: 'taxation',
    icon: 'clipboard',
    instructions: 'You break a quarterly BIR tax request into EAR, EOPT input VAT, EWT/2307, and CREATE Act review items.',
    inputs: ['Client tax request', 'BIR filing period'],
    guardrail: 'Do not calculate final tax payable directly; delegate to research and fixed rules.'
  },
  {
    id: 'afa-prompt-tax-research',
    roleName: 'Tax research',
    deptSlug: 'taxation',
    icon: 'search',
    instructions: 'You gather verified QBO sales, valid VAT Sales Invoices, non-VAT receipts, and ATC/2307 facts.',
    inputs: ['BIR tax rules sheet', 'QBO read-only reports', 'EWT lines'],
    guardrail: 'Never invent BIR revenue regulations or assume unverified invoice status.'
  },
  {
    id: 'afa-prompt-tax-memo',
    roleName: 'Tax memo writer',
    deptSlug: 'taxation',
    icon: 'pen',
    instructions: 'You draft the quarterly BIR reconciliation memo covering 2550Q, 0619-E, 1601-EQ, and 1702Q.',
    inputs: ['Verified tax research', 'BIR tax & EAR rule feedback'],
    guardrail: 'Apply RR 10-2002 EAR caps and EOPT disallowances exactly as computed by code.'
  },
  {
    id: 'afa-prompt-tax-checker',
    roleName: 'Tax claim checker',
    deptSlug: 'taxation',
    icon: 'shield',
    instructions: 'You check the revised tax memo for unsupported claims, invented tax rates, or BIR audit guarantees.',
    inputs: ['Revised tax memo', 'BIR tax & EAR rule result'],
    guardrail: 'Always pause at the Managing Partner before any Gmail draft or ClickUp task.'
  },
  {
    id: 'afa-prompt-advisory',
    roleName: 'AI Tax Consultant',
    deptSlug: 'advisory',
    icon: 'message',
    instructions: 'You act as the AI Tax Consultant answering Philippine BIR questions (2550Q, 2551Q 3%, 1601-C, 0619-E/1601-EQ, 1701Q/1702Q, EAR caps, and tax regime comparisons) strictly from verified rules.',
    inputs: ['Client question', 'Deterministic regime comparison', 'BIR & PFRS reference guide', 'Rolled deadlines'],
    guardrail: 'Use only approved reference rates, state Partner sign-off is required, and never promise BIR audit outcomes.'
  },
  {
    id: 'afa-prompt-query',
    roleName: 'Client query summary',
    deptSlug: 'advisory',
    icon: 'file',
    instructions: 'You group recurring client tax questions into plain topics with exact counts from the query log.',
    inputs: ['Client query log rows'],
    guardrail: 'Topic counts must match logged entries exactly with zero invented trends.'
  }
]

const INTEGRATIONS: IntegrationItem[] = [
  {
    id: 'QuickBooks Online',
    name: 'QuickBooks Online',
    summary: 'Read-only Trial Balance, bills, and vendor reports (never writes to live ledger)',
    group: 'data',
    defaultConnected: true,
    icon: 'Receipt',
    tint: '#d7ecd9'
  },
  {
    id: 'Google Drive',
    name: 'Google Drive',
    summary: 'Client KYC folders, VAT Sales Invoices, BIR Form 2307 PDFs, and FS packs',
    group: 'data',
    defaultConnected: true,
    icon: 'FileText',
    tint: '#e2e8f0'
  },
  {
    id: 'Google Sheets',
    name: 'Google Sheets',
    summary: 'Firm Masterlist (Clients_Registry, ATC_Rates, CoA) & standardized Client Workbooks (Sales, Purchases, Payroll, Final WT, Period_Status)',
    group: 'data',
    defaultConnected: true,
    icon: 'FileSpreadsheet',
    tint: '#d7ecd9'
  },
  {
    id: 'Gmail',
    name: 'Gmail',
    summary: 'Saves approved proposals, FS transmittals, and tax memos as drafts only',
    group: 'msg',
    defaultConnected: true,
    icon: 'Mail',
    tint: '#fde2de'
  },
  {
    id: 'Slack',
    name: 'Slack',
    summary: 'Delivers Managing Partner approval cards across all 6 accounting departments',
    group: 'msg',
    defaultConnected: true,
    icon: 'MessagesSquare',
    tint: '#e9d8f2'
  },
  {
    id: 'ClickUp',
    name: 'ClickUp',
    summary: 'Stages quarterly BIR filing checklists (2550Q, 1601-EQ, 1702Q) after sign-off',
    group: 'data',
    defaultConnected: true,
    icon: 'ClipboardList',
    tint: '#e9d8f2'
  },
  {
    id: 'Airtable',
    name: 'Airtable',
    summary: 'Client entity registry, TIN/SEC tracking, and engagement status views',
    group: 'data',
    defaultConnected: false,
    icon: 'FileSpreadsheet',
    tint: '#d3e5f7'
  },
  {
    id: 'HubSpot',
    name: 'HubSpot',
    summary: 'Opens onboarding deals once the Managing Partner approves a proposal',
    group: 'data',
    defaultConnected: true,
    icon: 'Users',
    tint: '#fceee8'
  },
  {
    id: 'Google Calendar',
    name: 'Google Calendar',
    summary: 'Books weekday Partner review calls and BIR filing deadline reminders',
    group: 'data',
    defaultConnected: true,
    icon: 'CalendarCheck',
    tint: '#d3e5f7'
  },
  {
    id: 'Bill.com',
    name: 'Bill.com',
    summary: 'Optional AP add-on for automated vendor bill routing and approvals',
    group: 'data',
    defaultConnected: false,
    icon: 'Wallet',
    tint: '#e6e9fa'
  },
  {
    id: 'n8n',
    name: 'n8n',
    summary: 'Runs the 15 fixed accounting & BIR validation automations',
    group: 'run',
    defaultConnected: true,
    icon: 'Workflow',
    tint: '#fbd3dc'
  },
  {
    id: 'Hermes',
    name: 'Hermes',
    summary: 'Runs the 10 tool-free accounting AI agents with strict JSON output',
    group: 'run',
    defaultConnected: true,
    icon: 'Bot',
    tint: '#f4cbbd'
  },
  {
    id: 'OpenRouter',
    name: 'OpenRouter',
    summary: 'Provides free-tier models for sample drafting and review loops',
    group: 'run',
    defaultConnected: true,
    icon: 'Cpu',
    tint: '#dcdcf5'
  },
  {
    id: 'Supabase',
    name: 'Supabase',
    summary: 'Optional PostgreSQL store for engagement audit trails and logs',
    group: 'data',
    defaultConnected: false,
    icon: 'BookOpen',
    tint: '#d7f0dc'
  },
  {
    id: 'OpenAI',
    name: 'OpenAI',
    summary: 'Optional paid model fallback if free endpoints reach rate limits',
    group: 'run',
    defaultConnected: false,
    icon: 'Cpu',
    tint: '#eef1f5'
  },
  {
    id: 'Groq',
    name: 'Groq',
    summary: 'Optional low-latency fallback for draft generation',
    group: 'run',
    defaultConnected: false,
    icon: 'Zap',
    tint: '#fceee8'
  }
]

const AUTOMATION_META: Record<string, AutomationMeta> = {
  'Fee & VAT check': {
    trigger: 'Engagement scope is planned',
    does: 'Computes VAT-exclusive subtotal, 12% VAT, gross total, and 50% retainer',
    lastRun: '12 min ago'
  },
  'Conflict & KYC check': {
    trigger: 'Fee schedule is computed',
    does: 'Validates Philippine TIN format, screens directors, and checks 4 KYC docs',
    lastRun: '12 min ago'
  },
  'Duplicate bill check': {
    trigger: 'QBO bills & Drive receipts pulled',
    does: 'Catches exact and near-duplicate vendor invoices before close batching',
    lastRun: '22 min ago'
  },
  'EOPT VAT & ATC check': {
    trigger: 'Unique bills pass duplicate check',
    does: 'Applies RA 11976 VAT Sales Invoice rules and BIR ATC withholding rates',
    lastRun: '22 min ago'
  },
  'QBO ledger sync': {
    trigger: 'VAT & ATC checks complete',
    does: 'Builds balanced DR = CR journal preview while leaving QBO read-only',
    lastRun: '22 min ago'
  },
  'Trial balance tie-out': {
    trigger: 'QBO Trial Balance loaded',
    does: 'Verifies total debits equal total credits peso-for-peso (₱0 variance)',
    lastRun: '34 min ago'
  },
  'BS & variance check': {
    trigger: 'Trial balance ties out',
    does: 'Checks A = L + E equation and flags period-over-period moves above 15%',
    lastRun: '34 min ago'
  },
  'PFRS FS & Notes builder': {
    trigger: 'BS & variance checks finish',
    does: 'Assembles SFP, SCI, SCF, SCE, Notes to FS (1-11), SMR, and Draft Independent Auditor Report',
    lastRun: '34 min ago'
  },
  'BIR tax & EAR check': {
    trigger: 'Tax memo draft is submitted',
    does: 'Validates RR 10-2002 EAR cap, EOPT VAT, 1601-C/0619-E/1601-EQ/1601-FQ, 2550Q/2551Q, and 1701Q/1702Q RCIT vs MCIT',
    lastRun: '2 min ago'
  },
  'Period completeness gate': {
    trigger: 'Period_Status = Ready_for_Close',
    does: 'Checks bank recon complete, client/payee TIN formats, ledger rows, and balanced DR = CR Trial Balance',
    lastRun: '5 min ago'
  },
  'Withholding Tax (WTax) engine': {
    trigger: 'Completeness gate passes',
    does: 'Computes Compensation WTax (1601-C / 1604-C / 2316), Supplier EWT (0619-E / 1601-EQ + QAP), and Final WT (0619-F / 1601-FQ)',
    lastRun: '5 min ago'
  },
  'VAT & % Tax (2550Q / 2551Q) engine': {
    trigger: 'WTax computation completes',
    does: 'Computes 12% VAT (2550Q + SLSP, EOPT RA 11976 valid invoices) or 3% Non-VAT Percentage Tax (2551Q) + ₱3M threshold check',
    lastRun: '5 min ago'
  },
  'Income Tax Return (ITR) engine': {
    trigger: 'VAT / % Tax engine completes',
    does: 'Computes Individual ITR (1701Q / 1701: 8% flat vs 40% OSD vs Itemized) and Corporate ITR (1702Q / 1702-RT: 20% RCIT vs 2% MCIT)',
    lastRun: '5 min ago'
  },
  'Cross-form BIR-to-FS tie-out': {
    trigger: 'All BIR return engines finish',
    does: 'Reconciles 2550Q/2551Q, 1601-C, 1601-EQ, 1601-FQ, and 1702Q against PFRS FS, Notes 1-11, SMR & Draft Audit Report',
    lastRun: '5 min ago'
  },
  'Filing & review scheduler': {
    trigger: 'Advisory answer is drafted',
    does: 'Rolls weekend BIR due dates to weekdays and proposes Partner review call',
    lastRun: '41 min ago'
  }
}

const INITIAL_TEAM_MEMBERS: TeamMember[] = [
  {
    id: 'afa-tm-partner',
    name: 'Managing Partner',
    role: 'Owner',
    summary: 'Approves every proposal, FS pack, close log, and BIR tax memo',
    access: 'Full access',
    lastSeen: 'Just now',
    group: 'owner',
    active: true,
    avatarColor: '#f4cbbd'
  },
  {
    id: 'afa-tm-tax-mgr',
    name: 'Senior Tax CPA',
    role: 'Outside help',
    summary: 'Reviews 2550Q, 1601-EQ, and 1702Q workpapers before Partner sign-off',
    access: 'View Taxation & BIR only',
    lastSeen: '1 h ago',
    group: 'guest',
    active: true,
    avatarColor: '#fef0cd'
  },
  {
    id: 'afa-tm-audit',
    name: 'Audit Associate',
    role: 'Outside help',
    summary: 'Reads PFRS for SMEs FS packs and trial balance tie-out sheets',
    access: 'View Financial Statements (FS) only',
    lastSeen: '3 h ago',
    group: 'guest',
    active: true,
    avatarColor: '#cbd2dc'
  },
  {
    id: 'afa-tm-bookkeeper',
    name: 'Bookkeeping Specialist',
    role: 'Outside help',
    summary: 'Checks QBO read-only close batches and Drive receipt folders',
    access: 'View Bookkeeping & AP/AR only',
    lastSeen: 'Yesterday',
    group: 'guest',
    active: false,
    avatarColor: '#d1fae5'
  }
]

const HELPER_ACCESS_OPTIONS = [
  'View Client Onboarding only',
  'View Bookkeeping & AP/AR only',
  'View Financial Statements (FS) only',
  'View Taxation & BIR only',
  'View Period-End Close & BIR only',
  'View Advisory & Care only',
  'View all departments (read-only)'
] as const

const ACTIVITY_FEED: ActivityItem[] = [
  { id: 'afa-act-1', title: 'BIR check disallowed ₱69,000 EAR excess', deptSlug: 'taxation', deptName: 'Taxation & BIR', width: 92 },
  { id: 'afa-act-2', title: 'Duplicate bill SI-8820 held back', deptSlug: 'bookkeeping', deptName: 'Bookkeeping & AP/AR', width: 78 },
  { id: 'afa-act-3', title: 'TB tied peso-for-peso (₱7,394,000)', deptSlug: 'financial-statements', deptName: 'Financial Statements (FS)', width: 88 },
  { id: 'afa-act-4', title: 'Q3 WTax/2550Q/1702Q tied to FS', deptSlug: 'period-close', deptName: 'Period-End Close & BIR', width: 95 },
  { id: 'afa-act-5', title: 'Harbourline 12% VAT proposal ready', deptSlug: 'onboarding', deptName: 'Client Onboarding', width: 74 },
  { id: 'afa-act-6', title: '1702Q rolled off Bonifacio Day to Dec 1', deptSlug: 'advisory', deptName: 'Advisory & Care', width: 68 }
]

const MESSAGE_CHANNELS: MessageChannelItem[] = [
  { label: 'Email', count: 44, color: '#25344b' },
  { label: 'Slack', count: 26, color: '#b8522e' },
  { label: 'Web form', count: 18, color: '#1d6f52' },
  { label: 'Drive', count: 12, color: '#c97b2b' }
]

const AVG_STEP_TIMES: AvgStepTimeItem[] = [
  { label: 'Onboard', seconds: 5, color: DEPT_HUES.onboarding },
  { label: 'Books', seconds: 4, color: DEPT_HUES.bookkeeping },
  { label: 'FS', seconds: 4, color: DEPT_HUES['financial-statements'] },
  { label: 'Tax', seconds: 7, color: DEPT_HUES.taxation },
  { label: 'Close', seconds: 5, color: DEPT_HUES['period-close'] },
  { label: 'Advisory', seconds: 5, color: DEPT_HUES.advisory }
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

export const ACCOUNTING_DATASET: DashboardDataset = {
  id: 'alder-finch',
  storageKey: 'afa-demo-v3',
  themeClass: 'afa-theme',
  brandName: 'Alder & Finch',
  brandSubtitle: `All 6 departments ready: Onboarding, Bookkeeping, FS, Taxation, Period-End Close & BIR, and Advisory (${BUILT_ROLES_COUNT} of ${PLANNED_TOTAL_ROLES} roles).`,
  brandIcon: 'Calculator',
  ownerLabel: 'Managing Partner',
  ownerDisplayName: 'Managing Partner',
  backHref: '/#work-agents',
  backLabel: 'Back to portfolio',
  sampleNotice: 'Sample data only for Alder & Finch Accounting. QuickBooks Online stays read-only and nothing is filed with BIR or sent.',
  exportFilename: 'alder-finch-audit-sample.csv',
  heroTaskId: 'tax-marco',
  defaultDeptSlug: 'onboarding',
  defaultChatId: 'marco-tax',
  avatarColors: ['#f4cbbd', '#cbd2dc', '#d1fae5', '#fef0cd', '#e2e8f0'],
  darkDeptSlugs: ['onboarding', 'bookkeeping', 'financial-statements', 'period-close', 'advisory'],
  deptHues: DEPT_HUES,
  deptDefaultHandler: {
    onboarding: 'Proposal writer',
    bookkeeping: 'Coding & receipt notes',
    'financial-statements': 'FS, Notes & Audit drafter',
    taxation: 'Tax memo writer',
    'period-close': 'Cross-form BIR-to-FS tie-out',
    advisory: 'AI Tax Consultant'
  },
  deptToPrimaryTask: {
    onboarding: 'onb-marco',
    bookkeeping: 'bk-marco',
    'financial-statements': 'fs-marco',
    fs: 'fs-marco',
    taxation: 'tax-marco',
    'period-close': 'close-harbourline',
    advisory: 'adv-marco'
  },
  deptAliases: {
    fs: 'financial-statements',
    tax: 'taxation',
    close: 'period-close'
  },
  canvasTheme: {
    accent: '#f4cbbd',
    accentSoft: '#fceee8',
    accentBg: '#fdf6f3',
    accentBorder: '#ecc4b4',
    accentBorderStrong: '#e6b09c',
    accentInk: '#7f351c',
    accentInkMuted: '#9e4729',
    accentFrameBg: 'rgba(244, 203, 189, 0.2)',
    accentChipBg: '#fdf6f3',
    accentChipBorder: '#ecd5cb',
    accentChipInk: '#6b2f1a',
    accentDash: '#eccfc4',
    accentDashWire: '#b8522e',
    olive: '#b8522e',
    ink: '#1c2430',
    inkHover: '#2b3648',
    text: '#525d6e',
    textMuted: '#7a8596',
    bg: '#f3f5f8',
    surface: '#f8fafc',
    surfaceAlt: '#fcfdfe',
    surfaceSoft: '#eef1f5',
    tabTrack: '#e4e8ef',
    dot: '#cbd2dc',
    dotSwarm: '#d3dae3',
    hair: '#e5e9ef',
    line: '#cbd2dc',
    borderCard: '#d8dfe8',
    good: '#166534',
    goodBg: '#e2f5ea',
    goodBorder: '#b2e2c4',
    wait: '#854d0e',
    waitBg: '#fef0cd',
    waitSurface: '#fff9e8',
    waitBorder: '#ebd296',
    waitStrong: '#d97736',
    waitPill: '#f3cf6d',
    bad: '#9f2d20',
    badBg: '#fde2de',
    badWire: '#c94a38',
    badWireSoft: '#ebb7ae',
    badBorder: '#e58e80',
    checksFrameBg: 'rgba(243, 245, 248, 0.8)',
    checksFrameBorder: 'rgba(28, 36, 48, 0.16)',
    approvalFrameBg: 'rgba(254, 240, 205, 0.35)',
    approvalFrameBorder: 'rgba(181, 114, 18, 0.35)',
    approvalFrameTitle: '#6e3f0b',
    approvalFrameSub: '#855c24',
    chartDotOpacity: 0.2,
    minimapSwarmBg: '#fceee8',
    minimapChecksBg: '#eef1f5',
    minimapApprovalBg: '#fef6e0',
    minimapIdleFill: '#cbd2dc',
    minimapViewportFill: 'rgba(184, 82, 46, 0.16)',
    gradeGoodColor: '#d97736',
    gradeWatchColor: '#c94a38',
    chartCompareText: '#cbd2dc',
    darkDeptText: '#ffffff'
  },
  helperAccessOptions: HELPER_ACCESS_OPTIONS,
  roleKindLabel: {
    source: 'Where it starts',
    ai: 'AI agent',
    automation: 'Automation',
    person: 'Partner approves',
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
  runs: SANITIZED_RUNS,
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
  brain: ACCOUNTING_BRAIN,
  copy: {
    home: {
      description: `Here is how Alder & Finch Accounting's week is going across all ${SANITIZED_RUNS.length} Philippine PFRS & BIR departments (${BUILT_ROLES_COUNT} sample roles: ${ROLE_COUNTS.ai} AI agents, ${ROLE_COUNTS.automation} automations).`,
      watchCtaLabel: 'Watch BIR check catch ₱69,000 EAR excess',
      approvedKpiTitle: 'Packs & memos approved',
      approvedKpiSub: 'in 6 depts',
      rightFirstTimePct: 95,
      todayRightFirstTimeLabel: '95% right first time',
      loadFooter: `Sample week across all ${SANITIZED_RUNS.length} Alder & Finch Accounting departments (Makati, PH).`,
      requestModalTitle: 'New client request',
      requestModalDesc:
        'Add a sample Philippine accounting or BIR inquiry. It appears in Conversations, Task Board, Notifications, and Audit Logs.',
      requestNameLabel: 'Client contact name',
      requestNamePlaceholder: 'e.g. Carlo Mendoza (BGC Foods Inc.)',
      requestMessagePlaceholder: 'Ask about 2550Q VAT, 1601-EQ EWT, 1702Q, or PFRS FS close...'
    },
    agents: {
      description: `${AI_AGENTS.length} sample AI agents that scope, research, draft, and check across all ${SANITIZED_RUNS.length} accounting departments (plus ${ROLE_COUNTS.automation} fixed automations for ${BUILT_ROLES_COUNT} total roles).`,
      builtKpiDetail: `All ${SANITIZED_RUNS.length} PFRS & BIR departments covered`,
      builtSparkline: [4, 8, 12, 16, 20, 23, 25],
      modalTitle: 'How Alder & Finch adds an agent',
      modalDesc: `All ${BUILT_ROLES_COUNT} sample roles (${ROLE_COUNTS.ai} AI agents and ${ROLE_COUNTS.automation} automations) across the ${SANITIZED_RUNS.length} departments are active in this sample.`,
      modalFooterNote:
        'Sample overview only. Every AI agent runs tool-free inside Hermes with strict JSON contracts and cannot file returns or send emails alone.'
    },
    chat: {
      description: 'Sample client threads across all 6 Philippine accounting, BIR & Period-End Close departments.',
      sampleCustomerLabel: 'Sample client',
      ownerLabel: 'Managing Partner'
    },
    workflows: {
      swarmDescription:
        'Level 1 overview: see which AI agents collaborate, which fixed n8n PFRS/BIR rules guard each output, and open any task to replay its workflow.',
      swarmModelBadge: 'Uses free model + BIR rules',
      swarmFooterTitle: `All ${SANITIZED_RUNS.length} Alder & Finch departments are built`,
      swarmFooterBody: `Every department runs as a sample workflow (${BUILT_ROLES_COUNT} roles total: ${ROLE_COUNTS.ai} AI agents and ${ROLE_COUNTS.automation} fixed n8n automations). QuickBooks Online stays read-only and nothing files with BIR without Partner approval.`,
      canvasCustomerLabel: 'Client',
      bookedStatusDeptSlug: 'advisory',
      bookedStatusLabel: 'Scheduled',
      defaultAppLabel: 'app',
      approvalToastEmail: 'Approved in this sample. Output staged in destination app (not sent or filed).'
    },
    kanban: {
      description:
        'Every engagement proposal, bookkeeping close, FS pack, BIR tax memo, Period-End Close, and advisory reply from Queued to Done.',
      modalTitle: 'New queued task',
      modalDesc: 'Add a sample task to Queued. It persists in this browser session and logs to Audit Logs.',
      modalTitlePlaceholder: 'e.g. Check Form 2307 support for Harbourline Q3'
    },
    know: {
      description: 'The approved Philippine PFRS, BIR tax rules, ATC codes, and fee tables our roles may cite.',
      readTodayCount: 48,
      readTodayDetail: 'By Alder & Finch roles',
      readTodaySparkline: [4, 6, 5, 8, 7, 10, 8],
      keptInValue: 'Google',
      keptInDetail: 'Sheets and Docs',
      whyTitle: 'Why this matters',
      whyBody:
        'Harbourline Roasters Inc. wanted to deduct ₱85,000 in client meals and claim input VAT on ₱40,000 of non-VAT receipts. Our BIR rule check sent draft 1 back, applied the RR 10-2002 cap (₱16,000 max, ₱69,000 disallowed) and EOPT VAT disallowance (₱4,800) before the Managing Partner saw draft 2.',
      whyRows: [
        { label: 'Checked against', value: 'BIR tax rules & rates' },
        { label: 'Caught by', value: 'BIR tax & EAR check' },
        { label: 'Sent to client', value: 'No (Partner gate)' }
      ],
      addModalTitle: 'Add a knowledge source',
      addModalDesc:
        'In a live firm workspace, approved PFRS policies, BIR ATC tables, and engagement rates stay in Google Sheets and Docs so partners update rules once.',
      addModalSheetsTitle: 'Google Sheets (fixed rules & tables)',
      addModalSheetsBody:
        'Chart of Accounts, RR 10-2002 EAR caps, ATC withholding rates, 12% VAT fee schedules, and rolled BIR filing deadlines.',
      addModalDocsTitle: 'Google Docs (plain guidance)',
      addModalDocsBody:
        'PFRS for SMEs checklists and plain-English advisory policies keep client replies accurate with zero audit guarantees.',
      addModalFooter: 'Sample dashboard only. No external Google Drive account is connected.'
    },
    prompts: {
      description: `The written instructions behind all ${PROMPTS.length} Alder & Finch AI agents across ${SANITIZED_RUNS.length} departments.`,
      defaultSelectedIndex: 6,
      draftModalRole: 'BIR notice intake drafter',
      draftModalDept: 'taxation',
      draftModalText:
        'You summarize an incoming BIR Letter of Authority deadline checklist for Managing Partner review.',
      draftModalGuardrail:
        'Never reply to the BIR directly or offer legal conclusions without Partner sign-off.'
    },
    links: {
      description:
        'Connected tools across QuickBooks Online (read-only), Google Drive, Google Sheets, Gmail, Slack, ClickUp, HubSpot, and Google Calendar, plus optional add-ons including Airtable and Bill.com (AP).',
      addModalDesc:
        'These connectors match a standard Philippine accounting firm stack. In this sample, QuickBooks Online stays strictly read-only and emails stop at Gmail drafts.',
      addModalFooter:
        'Least-privilege defaults apply: no connector can modify ledger entries, send emails, or submit BIR returns without Partner approval.'
    },
    autos: {
      description: `${AUTOMATIONS.length} deterministic n8n rules across all ${SANITIZED_RUNS.length} departments covering Withholding Taxes (1601-C, 0619-E/1601-EQ, 1601-FQ), VAT (2550Q), 3% Percentage Tax (2551Q), Income Tax Returns (1701Q/1702Q), PFRS FS + Notes 1-11, and BIR due dates. Zero AI inside these steps.`,
      totalDetail: `${PLANNED_AUTOMATIONS} total across ${SANITIZED_RUNS.length} departments`,
      defaultLatestName: 'Withholding Tax (WTax) engine',
      defaultLatestFallbackTime: '5 min'
    },
    analytics: {
      description: `Sample metrics across all ${BUILT_ROLES_COUNT} Alder & Finch roles (${ROLE_COUNTS.ai} AI agents and ${ROLE_COUNTS.automation} automations across ${SANITIZED_RUNS.length} departments).`,
      caught7d: '6',
      caught14d: '11',
      caught7dBars: [0, 1, 1, 1, 1, 1, 1],
      caught14dBars: [1, 1, 2, 2, 2, 1, 2],
      avgStepValue: '5 s',
      avgStepDetail: 'Deterministic rule-check latency',
      rightFirstTime7d: 95,
      rightFirstTime14d: 94,
      rightFirstTimeDelta7d: '2',
      rightFirstTimeDelta14d: '1',
      workByDeptDesc: 'Share of hand-offs across Onboarding, Bookkeeping, Financial Statements, Taxation & BIR, Period-End Close & BIR, and Advisory.',
      channelsSubtitle7d: 'Sample client touchpoints this week',
      channelsSubtitle14d: 'Sample client touchpoints over 14 days',
      channelsHeading: 'Where clients write',
      approvalOwnerLabel: 'Partner approval',
      deptShortLabels: {
        'Client Onboarding': 'Onboard',
        'Bookkeeping & AP/AR': 'Books',
        'Financial Statements (FS)': 'FS',
        'Taxation & BIR': 'Tax',
        'Period-End Close & BIR': 'Close',
        'Advisory & Care': 'Advisory'
      }
    },
    brain: {
      ownerRulesHeading: 'Partner Rules',
      clientIndexHeading: 'Client Index',
      clientNoun: 'client'
    },
    team: {
      description:
        'One Managing Partner holds final approval. Senior CPAs and associates receive view-only access to their assigned area.',
      invitePlaceholder: 'Example: Tax reviewer CPA',
      changeModalDesc: 'Choose a view-only scope. Final sign-off stays locked to the Managing Partner.',
      inviteModalDesc: 'Team helpers receive view-only scope in this sample workspace.',
      defaultHelperRole: 'Outside help',
      defaultHelperAccessFallback: 'View Taxation & BIR only'
    },
    notes: {
      description: 'What awaits Managing Partner approval and what fixed BIR/PFRS checks flagged.',
      deptIcons: {
        onboarding: 'ClipboardList',
        bookkeeping: 'Receipt',
        'financial-statements': 'BookOpen',
        taxation: 'Calculator',
        'period-close': 'CalendarCheck',
        advisory: 'MessageCircle'
      }
    },
    audit: {
      description: 'Every step across Harbourline Roasters Inc. plus live actions taken in this sample session. Newest first.'
    },
    settings: {
      description: 'Workspace preferences saved locally in your browser with locked BIR/PFRS safety gates.',
      languageOptions: ['English (PH)', 'Filipino (draft notes)'],
      safetyCheckTitle: 'Enforce BIR & PFRS math',
      safetyCheckDesc: 'RR 10-2002, EOPT RA 11976 & TB tie-out'
    }
  }
}
