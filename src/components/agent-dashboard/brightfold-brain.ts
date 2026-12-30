import type { DemoBrainPack } from './types'

export const BRIGHTFOLD_BRAIN: DemoBrainPack = {
  summary:
    'The 5-layer Hermes memory powering Brightfold Solar: Owner Rules, Homeowner Index, Already Reported log, Learned Memories, and Proposed Memories awaiting approval.',
  ownerRules: [
    {
      id: 'bf-rule-1',
      title: 'Battery price floor',
      rule: 'Never quote the 13.5 kWh home battery below the $9,800 list price without owner approval.',
      category: 'Pricing',
      locked: true
    },
    {
      id: 'bf-rule-2',
      title: 'Draft-only customer email',
      rule: 'Save every quote, invoice, and warranty reply as a Gmail draft. Nothing sends automatically.',
      category: 'Safety',
      locked: true
    },
    {
      id: 'bf-rule-3',
      title: 'Weekday permit scheduling',
      rule: 'Schedule Austin Energy inspections and site visits on Monday-Friday business days only.',
      category: 'Operations'
    }
  ],
  clientIndex: [
    {
      id: 'bf-cli-1',
      name: 'Dana Whitlock',
      tag: 'Quote review',
      summary: '9.6 kW rooftop array + 13.5 kWh battery ($9,800 list price). Price check caught $8,200 mismatch.',
      preference: 'Prefers email summary before phone call',
      updatedAt: 'Today 10:12'
    },
    {
      id: 'bf-cli-2',
      name: 'Marcus Alvarez',
      tag: 'Site visit',
      summary: 'Enphase IQ8M microinverter install pending Austin Energy interconnection packet.',
      preference: 'Morning crew slots (8:00 AM-11:00 AM)',
      updatedAt: 'Today 09:40'
    },
    {
      id: 'bf-cli-3',
      name: 'Priya Nair',
      tag: 'Warranty',
      summary: '25-year panel warranty registered; inverter alert reminders active.',
      preference: 'SMS check-ins only',
      updatedAt: 'Yesterday'
    }
  ],
  alreadyReported: [
    {
      id: 'bf-rep-1',
      eventKey: 'quote-dana-battery-mismatch',
      summary: 'Flagged $8,200 vs $9,800 battery price mismatch on Dana Whitlock draft 1.',
      reportedBy: 'Price check',
      reportedAt: '14 min ago',
      status: 'Held'
    },
    {
      id: 'bf-rep-2',
      eventKey: 'inv-2044-deposit-draft',
      summary: 'Deposit invoice INV-2044 staged as draft with milestone split verified.',
      reportedBy: 'Deposit invoice',
      reportedAt: 'Today 09:20',
      status: 'Logged'
    },
    {
      id: 'bf-rep-3',
      eventKey: 'hoa-spotlight-privacy',
      summary: 'Verified homeowner street address removed before spotlight post approval.',
      reportedBy: 'Privacy check',
      reportedAt: 'Yesterday',
      status: 'Sent'
    }
  ],
  learnedMemories: [
    {
      id: 'bf-mem-1',
      text: 'Austin Energy interconnection packets require signed one-line diagram before crew dispatch.',
      scope: 'Operations',
      sourceRole: 'Crew notes',
      savedAt: '2 days ago',
      confidence: 'Verified'
    },
    {
      id: 'bf-mem-2',
      text: 'Enphase IQ8M quotes must pair with compatible combiner box SKU in the parts sheet.',
      scope: 'Sales',
      sourceRole: 'Price check',
      savedAt: '4 days ago',
      confidence: 'Verified'
    },
    {
      id: 'bf-mem-3',
      text: 'Never include exact homeowner street addresses in social spotlight drafts.',
      scope: 'Marketing',
      sourceRole: 'Owner',
      savedAt: '1 week ago',
      confidence: 'Pinned'
    }
  ],
  proposedMemories: [
    {
      id: 'bf-prop-1',
      text: 'Homeowners with tile roofs in Westlake require an extra 2 hours on the site-visit buffer.',
      scope: 'Operations',
      sourceRole: 'Crew notes',
      reason: 'Observed across 3 recent Westlake site visits with steeper pitch notes.',
      proposedAt: '18 min ago'
    },
    {
      id: 'bf-prop-2',
      text: 'Lead replies mentioning HOA approval convert faster when the 1-page packet PDF link is included.',
      scope: 'Sales',
      sourceRole: 'Research',
      reason: 'Repeated in 4 homeowner threads over the past 14 days.',
      proposedAt: '1 h ago'
    }
  ],
  schedules: [
    {
      id: 'bf-sch-1',
      name: 'Daily quote SLA sweep',
      cadence: 'Weekdays 8:00 AM',
      cron: '0 8 * * 1-5',
      does: 'Flags homeowner inquiries waiting more than 4 business hours without a draft.',
      deptSlug: 'sales',
      nextRun: 'Tomorrow 08:00',
      lastRun: 'Today 08:00',
      activeByDefault: true
    },
    {
      id: 'bf-sch-2',
      name: 'Permit & interconnection check',
      cadence: 'Mon & Thu 9:00 AM',
      cron: '0 9 * * 1,4',
      does: 'Audits open Austin Energy packets and rolls weekend target dates to weekdays.',
      deptSlug: 'operations',
      nextRun: 'Thu 09:00',
      lastRun: 'Mon 09:00',
      activeByDefault: true
    },
    {
      id: 'bf-sch-3',
      name: 'Deposit aging digest',
      cadence: 'Fridays 3:00 PM',
      cron: '0 15 * * 5',
      does: 'Lists approved solar quotes with unpaid deposit invoices as owner review notes.',
      deptSlug: 'finance',
      nextRun: 'Fri 15:00',
      lastRun: 'Last Fri',
      activeByDefault: true
    },
    {
      id: 'bf-sch-4',
      name: 'Warranty check-in sweep',
      cadence: 'Monthly 1st at 10:00 AM',
      cron: '0 10 1 * *',
      does: 'Drafts 30-day inverter health check-ins for newly commissioned installs.',
      deptSlug: 'customer-care',
      nextRun: 'Jan 1 10:00',
      lastRun: 'Dec 1',
      activeByDefault: true
    }
  ],
  governanceSwitches: [
    {
      id: 'bf-gov-draft',
      label: 'Draft-only email output',
      description: 'Prevents Sales and Customer care from sending emails without owner sign-off.',
      scope: 'Gmail',
      defaultOn: true,
      locked: true
    },
    {
      id: 'bf-gov-price',
      label: 'Enforce list-price floor',
      description: 'Blocks quotes below $9,800 battery list price and sends draft back automatically.',
      scope: 'Sales',
      defaultOn: true,
      locked: true
    },
    {
      id: 'bf-gov-privacy',
      label: 'Redact addresses in marketing',
      description: 'Strips street numbers and names from spotlight posts before approval.',
      scope: 'Marketing',
      defaultOn: true
    },
    {
      id: 'bf-gov-memory',
      label: 'Auto-propose durable memories',
      description: 'Allows agents to suggest new facts in Brain Layer 5 (never auto-saves).',
      scope: 'Brain',
      defaultOn: true
    },
    {
      id: 'bf-gov-ledger',
      label: 'Read-only invoice reference',
      description: 'Finance automation reads SKU pricing only and cannot alter live billing records.',
      scope: 'Finance',
      defaultOn: true,
      locked: true
    }
  ],
  evalMetrics: [
    {
      id: 'bf-ev-1',
      ruleName: 'Battery & array price check',
      deptName: 'Sales',
      passed: 48,
      total: 48,
      caughtBeforeApproval: 4,
      note: '100% caught stray $8,200 battery quotes'
    },
    {
      id: 'bf-ev-2',
      ruleName: 'Parts & combiner SKU match',
      deptName: 'Operations',
      passed: 34,
      total: 34,
      caughtBeforeApproval: 2,
      note: 'Verified Enphase IQ8M compatibility'
    },
    {
      id: 'bf-ev-3',
      ruleName: 'Milestone deposit math',
      deptName: 'Finance',
      passed: 29,
      total: 29,
      caughtBeforeApproval: 1,
      note: 'Exact $0.00 rounding variance'
    },
    {
      id: 'bf-ev-4',
      ruleName: 'Address privacy filter',
      deptName: 'Marketing',
      passed: 22,
      total: 22,
      caughtBeforeApproval: 3,
      note: 'Zero street addresses leaked to drafts'
    },
    {
      id: 'bf-ev-5',
      ruleName: 'Warranty term citation check',
      deptName: 'Customer care',
      passed: 41,
      total: 41,
      caughtBeforeApproval: 2,
      note: 'Matches 25-year panel coverage guide'
    }
  ],
  askPresets: [
    {
      id: 'bf-ask-1',
      question: "Why was Dana Whitlock's battery quote held?",
      answeredBy: 'Price check + Brain Layer 1',
      answer:
        "Dana Whitlock's Sales draft 1 listed the 13.5 kWh home battery at $8,200 instead of the $9,800 list price. Price check blocked it under Owner Rule 'Battery price floor', looped the draft back for revision, and paused for owner sign-off before reaching Gmail drafts.",
      citedLayers: ['Owner Rule: Battery price floor', 'Client Index: Dana Whitlock', 'Already Reported: quote-dana-battery-mismatch'],
      ruleChecks: ['Price floor $9,800 enforced', 'Send-back loop verified', 'Approval gate held'],
      relatedTaskId: 'sales-dana'
    },
    {
      id: 'bf-ask-2',
      question: 'What does Austin Energy require before dispatching a crew?',
      answeredBy: 'Crew notes + Learned Memory',
      answer:
        'A signed one-line diagram must be attached to the Austin Energy interconnection packet before crew dispatch, and site visits are scheduled strictly on Monday-Friday business days.',
      citedLayers: ['Learned Memory: Austin Energy packet', 'Owner Rule: Weekday permit scheduling'],
      ruleChecks: ['Weekday calendar check passed']
    },
    {
      id: 'bf-ask-3',
      question: 'Can Marketing publish homeowner street addresses in spotlight posts?',
      answeredBy: 'Privacy check + Governance',
      answer:
        'No. Learned Memory prohibits including exact street addresses in spotlight drafts, and the Marketing redaction governance switch strips street numbers before any post reaches owner review.',
      citedLayers: ['Learned Memory: No street addresses', 'Already Reported: hoa-spotlight-privacy'],
      ruleChecks: ['Address privacy filter active', 'Draft-only approval enforced']
    }
  ]
}
