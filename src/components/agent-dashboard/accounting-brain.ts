import type { DemoBrainPack } from './types'

export const ACCOUNTING_BRAIN: DemoBrainPack = {
  summary:
    'The 5-layer Hermes memory powering Alder & Finch Accounting: Partner Rules, Client Tax Profile Index, Already Reported log, Learned BIR/PFRS Memories, and Proposed Memories awaiting approval.',
  ownerRules: [
    {
      id: 'af-rule-1',
      title: 'Zero auto-filing & CPA Audit sign-off',
      rule: 'Never auto-file returns with BIR or SEC. Every Draft Independent Auditor Report must remain DRAFT_FOR_EXTERNAL_AUDITOR_CPA_REVIEW until a licensed PRC/BOA-accredited CPA signs.',
      category: 'Compliance',
      locked: true
    },
    {
      id: 'af-rule-2',
      title: 'EOPT Act (RA 11976) Input VAT gate',
      rule: 'Disallow Creditable Input VAT on non-VAT receipts or incomplete invoices automatically before any 2550Q computation.',
      category: 'BIR Rule',
      locked: true
    },
    {
      id: 'af-rule-3',
      title: 'Read-only QuickBooks Online ledger',
      rule: 'Pull Trial Balance and vendor bills read-only. Never post or mutate live client ledger entries without Partner approval.',
      category: 'Safety',
      locked: true
    },
    {
      id: 'af-rule-4',
      title: 'RR 10-2002 EAR cap enforcement',
      rule: 'Cap Entertainment, Amusement & Recreation at 0.50% of net sales (goods) or 1.00% (services) and disclose permanent differences in Note 11.',
      category: 'BIR Rule'
    }
  ],
  clientIndex: [
    {
      id: 'af-cli-1',
      name: 'Harbourline Roasters Inc.',
      tag: 'VAT Corp · MSME 20%',
      summary: 'Goods seller (0.50% EAR cap). Active Q3 close: 1601-C, 1601-EQ+QAP, 1601-FQ, 2550Q+SLSP, 1702Q & Interim PFRS FS.',
      preference: 'Hybrid QBO read-only + Drive workpapers',
      updatedAt: 'Today 10:05'
    },
    {
      id: 'af-cli-2',
      name: 'Manila Bean Coffee Studio',
      tag: 'Non-VAT · Sole Prop',
      summary: 'TIN 412-558-901-000. Services (1.00% EAR cap). Comparing 8% flat (₱124,000) vs Graduated + 40% OSD + 3% 2551Q (₱226,500).',
      preference: 'Standardized 10-tab Google Sheet workbook',
      updatedAt: 'Today 09:42'
    },
    {
      id: 'af-cli-3',
      name: 'Bayview Trading Corp.',
      tag: 'VAT Corp · MSME 20%',
      summary: 'Q1 2026 close approved (DR = CR = ₱2,323,600; Assets = L + E = ₱1,451,000).',
      preference: 'Client_Workbook_Template_FY2026.xlsx',
      updatedAt: 'Today 08:30'
    },
    {
      id: 'af-cli-4',
      name: 'Southgate Packaging Inc.',
      tag: 'VAT Corp · Q2 Closed',
      summary: 'Q2 Interim PFRS FS & 2550Q pack approved with ₱5,120,000 balanced Trial Balance.',
      preference: 'Monthly Slack summary to Partner',
      updatedAt: 'Yesterday'
    },
    {
      id: 'af-cli-5',
      name: 'Cavite Cold Brew Co.',
      tag: 'VAT Corp · MSME 20%',
      summary: 'TIN 007-993-210-000. August close (3 bills, ₱201,600 gross) and clean Q2 2550Q (₱73,200 payable) completed.',
      preference: 'Read-only QBO + Drive VAT Sales Invoices',
      updatedAt: 'Today 10:05'
    }
  ],
  alreadyReported: [
    {
      id: 'af-rep-1',
      eventKey: 'harbourline-q3-ear-cap',
      summary: 'RR 10-2002 EAR excess of ₱69,000 flagged and disallowed on Harbourline Q3 tax memo.',
      reportedBy: 'BIR tax & EAR check',
      reportedAt: '2 min ago',
      status: 'Held'
    },
    {
      id: 'af-rep-2',
      eventKey: 'harbourline-si-8820-dup',
      summary: 'Duplicate vendor bill SI-8820 (₱44,800) held before bookkeeping close batching.',
      reportedBy: 'Duplicate bill check',
      reportedAt: '22 min ago',
      status: 'Held'
    },
    {
      id: 'af-rep-3',
      eventKey: 'harbourline-eopt-4800',
      summary: 'Disallowed ₱4,800 Input VAT claimed on ₱40,000 of non-VAT receipts under RA 11976.',
      reportedBy: 'VAT & % Tax (2550Q / 2551Q) engine',
      reportedAt: '28 min ago',
      status: 'Logged'
    }
  ],
  learnedMemories: [
    {
      id: 'af-mem-1',
      text: 'Skip BIR Form 0619-E and 0619-F in months 3, 6, 9, and 12 because quarter-end returns 1601-EQ and 1601-FQ cover them.',
      scope: 'Period-End Close',
      sourceRole: 'Withholding Tax (WTax) engine',
      savedAt: '3 days ago',
      confidence: 'Verified'
    },
    {
      id: 'af-mem-2',
      text: 'Warn Non-VAT clients when annualized gross sales approach ₱3,000,000 to prepare mandatory VAT registration and stop 2551Q.',
      scope: 'Advisory',
      sourceRole: 'AI Tax Consultant',
      savedAt: '5 days ago',
      confidence: 'Verified'
    },
    {
      id: 'af-mem-3',
      text: 'Use 1 Firm Masterlist (Firm_Masterlist_BIR_Rules.xlsx) + 1 Standardized Workbook per SME client, or read-only QBO/Xero for audited corporations.',
      scope: 'Architecture',
      sourceRole: 'Managing Partner',
      savedAt: '1 week ago',
      confidence: 'Pinned'
    }
  ],
  proposedMemories: [
    {
      id: 'af-prop-1',
      text: 'Harbourline Roasters attaches issued supplier Form 2307 PDFs in Drive 2 days after payment runs; verify folder before 1601-EQ QAP lock (separate from received Form 2307 CWT credits for 1702Q SAWT).',
      scope: 'Harbourline',
      sourceRole: 'Tax research',
      reason: 'Seen across 3 consecutive monthly AP runs.',
      proposedAt: '12 min ago'
    },
    {
      id: 'af-prop-2',
      text: 'Manila Bean Coffee Studio qualifies for the 8% flat income tax option under TRAIN while annual gross sales stay below ₱3,000,000.',
      scope: 'Manila Bean',
      sourceRole: 'AI Tax Consultant',
      reason: 'Flagged during Q3 regime comparison against 3% 2551Q + Graduated OSD.',
      proposedAt: '40 min ago'
    }
  ],
  schedules: [
    {
      id: 'af-sch-1',
      name: 'Month-End WTax Close (1601-C / 0619-E / 0619-F)',
      cadence: 'Monthly 2nd business day 8:00 AM',
      cron: '0 8 2 * *',
      does: 'Generates 1601-C every month plus 0619-E & 0619-F in months 1 and 2 of each quarter.',
      deptSlug: 'period-close',
      nextRun: 'Mon, Nov 2 08:00',
      lastRun: 'Fri, Oct 2',
      activeByDefault: true
    },
    {
      id: 'af-sch-2',
      name: 'Quarter-End Close (2550Q / 2551Q / 1601-EQ / 1702Q)',
      cadence: 'Apr/Jul/Oct/Jan (2nd bus. day)',
      cron: '30 8 2 1,4,7,10 *',
      does: 'Runs completeness gate, WTax, VAT or 3% Percentage Tax, ITR, Interim FS & BIR-to-FS tie-out.',
      deptSlug: 'period-close',
      nextRun: 'Mon, Jan 4 08:30',
      lastRun: 'Fri, Oct 2',
      activeByDefault: true
    },
    {
      id: 'af-sch-3',
      name: 'Year-End Annualization & AFS (1604-C / 1702-RT)',
      cadence: 'Jan 5 annually 9:00 AM',
      cron: '0 9 5 1 *',
      does: 'Compiles annual alphalists, Annual ITR, PFRS AFS, Notes 1-11, SMR & Draft Audit Report.',
      deptSlug: 'period-close',
      nextRun: 'Tue, Jan 5 09:00',
      lastRun: 'Last Jan',
      activeByDefault: true
    },
    {
      id: 'af-sch-4',
      name: 'Duplicate bill & EOPT invoice scan',
      cadence: 'Weekdays 7:30 AM',
      cron: '30 7 * * 1-5',
      does: 'Screens incoming Drive receipts and QBO bills for duplicates and non-VAT Input VAT claims.',
      deptSlug: 'bookkeeping',
      nextRun: 'Tomorrow 07:30',
      lastRun: 'Today 07:30',
      activeByDefault: true
    },
    {
      id: 'af-sch-5',
      name: 'BIR deadline weekday roll reminder',
      cadence: 'Mondays 8:00 AM',
      cron: '0 8 * * 1',
      does: 'Checks upcoming 1601-C, 2550Q, 2551Q, 1601-EQ, and 1701Q/1702Q dates rolled off weekends and holidays.',
      deptSlug: 'advisory',
      nextRun: 'Mon, Oct 5 08:00',
      lastRun: 'Mon, Sep 28',
      activeByDefault: true
    }
  ],
  governanceSwitches: [
    {
      id: 'af-gov-file',
      label: 'Block auto-filing with BIR & SEC',
      description: 'Returns and Audited FS stop at Gmail draft and ClickUp checklist for CPA review.',
      scope: 'Compliance',
      defaultOn: true,
      locked: true
    },
    {
      id: 'af-gov-qbo',
      label: 'Read-only QuickBooks Online',
      description: 'Syncs Trial Balance and bills read-only; zero automated journal posts to live books.',
      scope: 'Bookkeeping',
      defaultOn: true,
      locked: true
    },
    {
      id: 'af-gov-eopt',
      label: 'Enforce EOPT Act (RA 11976)',
      description: 'Automatically sets Input VAT to ₱0 on non-VAT receipts before 2550Q build.',
      scope: 'Taxation',
      defaultOn: true,
      locked: true
    },
    {
      id: 'af-gov-cpa',
      label: 'Mark Audit Reports as CPA draft',
      description: 'Stamps DRAFT_FOR_EXTERNAL_AUDITOR_CPA_REVIEW on every generated audit draft.',
      scope: 'FS & Audit',
      defaultOn: true,
      locked: true
    },
    {
      id: 'af-gov-memory',
      label: 'Auto-propose client tax memories',
      description: 'Lets agents suggest client filing preferences in Layer 5 for Partner approval.',
      scope: 'Brain',
      defaultOn: true
    }
  ],
  evalMetrics: [
    {
      id: 'af-ev-1',
      ruleName: 'WTax engines (1601-C / EQ / FQ)',
      deptName: 'Period-End Close & BIR',
      passed: 42,
      total: 42,
      caughtBeforeApproval: 2,
      note: '14d window: skipped 0619-E/F on months 3/6/9/12'
    },
    {
      id: 'af-ev-2',
      ruleName: 'VAT (2550Q) & % Tax (2551Q)',
      deptName: 'Period-End Close & BIR',
      passed: 38,
      total: 38,
      caughtBeforeApproval: 3,
      note: '14d window: enforced RA 11976 & ₱3M threshold'
    },
    {
      id: 'af-ev-3',
      ruleName: 'ITR (1701Q / 1702Q / 1702-RT)',
      deptName: 'Period-End Close & BIR',
      passed: 27,
      total: 27,
      caughtBeforeApproval: 1,
      note: '14d window: CREATE 20% MSME RCIT vs 2% MCIT'
    },
    {
      id: 'af-ev-4',
      ruleName: 'Cross-form BIR-to-FS tie-out',
      deptName: 'Period-End Close & BIR',
      passed: 24,
      total: 24,
      caughtBeforeApproval: 1,
      note: '14d window: zero >2% variance mismatches'
    },
    {
      id: 'af-ev-5',
      ruleName: 'RR 10-2002 EAR cap check',
      deptName: 'Taxation & BIR',
      passed: 31,
      total: 31,
      caughtBeforeApproval: 4,
      note: '14d window: disallowed ₱69,000 Harbourline excess'
    },
    {
      id: 'af-ev-6',
      ruleName: 'Trial Balance & BS equation',
      deptName: 'Financial Statements (FS)',
      passed: 36,
      total: 36,
      caughtBeforeApproval: 0,
      note: '14d window: DR = CR and A = L + E exact ₱0.00 diff'
    }
  ],
  askPresets: [
    {
      id: 'af-ask-1',
      question: 'Should Manila Bean elect 8% flat or 3% 2551Q + Graduated OSD?',
      answeredBy: 'AI Tax Consultant + Brain Layer 2',
      answer:
        'For Manila Bean Coffee Studio (Non-VAT sole prop, TIN 412-558-901-000) on ₱1,800,000 annual gross sales (below ₱3,000,000): 8% flat = (₱1,800,000 - ₱250,000) × 8% = ₱124,000 total. Competing Graduated + 40% OSD + 3% 2551Q = ₱172,500 income tax (on ₱1,080,000 taxable) + ₱54,000 2551Q = ₱226,500. Confirm final election with the Managing Partner before filing 1701Q.',
      citedLayers: ['Client Index: Manila Bean Coffee Studio', 'Learned Memory: ₱3M VAT threshold'],
      ruleChecks: ['2551Q 3% path checked (₱54,000)', '₱3M VAT threshold verified', 'Partner sign-off disclaimer included'],
      relatedTaskId: 'adv-consultant'
    },
    {
      id: 'af-ask-2',
      question: 'Why was Harbourline EAR capped at ₱16,000 and ₱4,800 VAT disallowed?',
      answeredBy: 'BIR tax & EAR check + Brain Layer 3',
      answer:
        'Under RR 10-2002, sellers of goods are capped at 0.50% of net sales (0.50% × ₱3,200,000 = ₱16,000 max), so ₱69,000 of the ₱85,000 claimed meals is disallowed (lifting 1702Q taxable income from ₱284,000 book NI to ₱353,000). Under EOPT Act (RA 11976), ₱4,800 input VAT on ₱40,000 of non-VAT receipts is disallowed automatically.',
      citedLayers: ['Owner Rule: RR 10-2002 EAR cap enforcement', 'Owner Rule: EOPT Act Input VAT gate', 'Already Reported: harbourline-q3-ear-cap'],
      ruleChecks: ['₱69,000 EAR disallowance verified', '₱4,800 EOPT VAT disallowance logged'],
      relatedTaskId: 'tax-marco'
    },
    {
      id: 'af-ask-3',
      question: 'Why was duplicate bill SI-8820 held in Harbourline bookkeeping?',
      answeredBy: 'Duplicate bill check + Brain Layer 3',
      answer:
        'Metro Manila Power Inc. SI-8820 (₱44,800) matched posted bill BILL-2026-082 in QuickBooks Online (read-only). Duplicate bill check held it before batching and logged the event key harbourline-si-8820-dup in Already Reported so the close stays balanced at ₱488,000 DR = CR.',
      citedLayers: ['Owner Rule: Read-only QuickBooks Online ledger', 'Already Reported: harbourline-si-8820-dup'],
      ruleChecks: ['Exact invoice match confirmed', 'Zero live QBO ledger mutation'],
      relatedTaskId: 'bk-marco'
    },
    {
      id: 'af-ask-4',
      question: 'Why was 0619-E skipped on September (month 9)?',
      answeredBy: 'Withholding Tax (WTax) engine + Learned Memory',
      answer:
        'Under BIR rules stored in Brain Layer 4, monthly Forms 0619-E and 0619-F are filed only for months 1 and 2 of each quarter. Month 9 (quarter-end) is consolidated directly into quarterly BIR Form 1601-EQ + QAP (issued Form 2307s) and 1601-FQ.',
      citedLayers: ['Learned Memory: Skip 0619-E/F on months 3/6/9/12', 'Schedule: Month-End WTax Close'],
      ruleChecks: ['1601-EQ + QAP matched', 'Zero duplicate remittance risk'],
      relatedTaskId: 'close-harbourline'
    },
    {
      id: 'af-ask-5',
      question: 'Can this system sign or file the Audited FS automatically?',
      answeredBy: 'Governance + Owner Rule 1',
      answer:
        'No. Owner Rule 1 and locked Governance switches prevent automatic BIR or SEC filing. Annual Audited FS Draft Independent Auditor Reports carry status DRAFT_FOR_EXTERNAL_AUDITOR_CPA_REVIEW and require a licensed PRC/BOA-accredited External Auditor CPA signature.',
      citedLayers: ['Owner Rule: Zero auto-filing & CPA Audit sign-off', 'Governance: Mark Audit Reports as CPA draft'],
      ruleChecks: ['Auto-filing blocked', 'External Auditor CPA gate locked'],
      relatedTaskId: 'fs-annual-afs'
    }
  ]
}
