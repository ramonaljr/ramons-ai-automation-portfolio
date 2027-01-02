import type { DemoBrainPack } from './types'

export const BRIGHTFOLD_BRAIN: DemoBrainPack = {
  summary:
    'The 5-layer Hermes memory powering Brightfold Solar in Bayside: Owner Rules, Homeowner Index, Already Reported log, Learned Memories, and Proposed Memories awaiting approval.',
  ownerRules: [
    {
      id: 'bf-rule-1',
      title: 'Battery price floor',
      rule: 'Never quote the 10 kWh battery below the $9,800 list price or the 6.6 kW solar system below $7,900 without owner approval.',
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
      title: 'Weekday permit & visit scheduling',
      rule: 'Schedule Bayside permit due dates, grid connection approvals, and crew site visits on Monday-Friday business days only.',
      category: 'Operations'
    }
  ],
  clientIndex: [
    {
      id: 'bf-cli-1',
      name: 'Dana Whitlock',
      tag: 'Quote BF-1042',
      summary:
        '6.6 kW solar system ($7,900) + 10 kWh battery ($9,800) = $17,700. Hybrid inverter included; Price check caught $8,200 on draft 1 and draft 2 corrected it.',
      preference: 'Weekday morning site visit; meter box on side of house, dog in backyard',
      updatedAt: 'Today 10:12'
    },
    {
      id: 'bf-cli-2',
      name: 'Helen Marsh',
      tag: 'Overdue deposit',
      summary:
        '6.6 kW solar system ($7,900) + EV wall charger ($1,650) = $9,550. Deposit invoice INV-2043 ($2,865, 30%) is 8 days overdue; visit booked Fri Jan 8.',
      preference: 'Email updates for schedule confirmations',
      updatedAt: 'Today 09:40'
    },
    {
      id: 'bf-cli-3',
      name: 'Harbour Road Cafe',
      tag: 'Paid deposit',
      summary:
        '5 kW commercial rooftop solar package ($5,900). Deposit invoice INV-2041 ($1,770) paid on time; roof measure booked Mon Jan 11.',
      preference: 'Commercial invoices sent to cafe accounts email',
      updatedAt: 'Today 09:55'
    },
    {
      id: 'bf-cli-4',
      name: 'Priya Nair',
      tag: 'Review spotlight',
      summary:
        '5-star rooftop solar review thanking the crew for a tidy install. Spotlight post and reply approved for the social queue (first name only).',
      preference: 'First name and suburb only in public posts',
      updatedAt: 'Today 11:05'
    }
  ],
  alreadyReported: [
    {
      id: 'bf-rep-1',
      eventKey: 'quote-dana-battery-mismatch',
      summary: 'Flagged $8,200 vs $9,800 battery price mismatch on Dana Whitlock draft 1; draft 2 corrected BF-1042 to $17,700.',
      reportedBy: 'Price check',
      reportedAt: '14 min ago',
      status: 'Held'
    },
    {
      id: 'bf-rep-2',
      eventKey: 'inv-2044-deposit-draft',
      summary: 'Deposit invoice INV-2044 ($5,310, due Mon 4 Jan 2027) staged as draft with milestone split verified.',
      reportedBy: 'Deposit invoice',
      reportedAt: 'Today 09:20',
      status: 'Logged'
    },
    {
      id: 'bf-rep-3',
      eventKey: 'bayside-spotlight-privacy',
      summary: 'Verified homeowner surname and street address removed before spotlight post entered the review queue.',
      reportedBy: 'Post scheduler',
      reportedAt: 'Yesterday',
      status: 'Sent'
    }
  ],
  learnedMemories: [
    {
      id: 'bf-mem-1',
      text: 'Grid connection approval due dates must fall on Monday-Friday business days after Battery module, 5 kWh stock arrival.',
      scope: 'Operations',
      sourceRole: 'Crew notes',
      savedAt: '2 days ago',
      confidence: 'Verified'
    },
    {
      id: 'bf-mem-2',
      text: '6.6 kW solar + 10 kWh battery quotes pair two 5 kWh battery modules with a hybrid inverter on the Parts list.',
      scope: 'Sales',
      sourceRole: 'Price check',
      savedAt: '4 days ago',
      confidence: 'Verified'
    },
    {
      id: 'bf-mem-3',
      text: 'Never include exact homeowner surnames or street addresses in Bayside spotlight post drafts.',
      scope: 'Marketing',
      sourceRole: 'Post scheduler',
      savedAt: '1 week ago',
      confidence: 'Pinned'
    }
  ],
  proposedMemories: [
    {
      id: 'bf-prop-1',
      text: 'Bayside jobs with side-mounted meter boxes and pets in the backyard should note gate access on Crew notes before dispatch.',
      scope: 'Operations',
      sourceRole: 'Crew notes',
      reason: 'Observed in Dana Whitlock quote BF-1042 and two recent residential site visits.',
      proposedAt: '18 min ago'
    },
    {
      id: 'bf-prop-2',
      text: 'Quote replies referencing a neighbour price should omit the anecdotal figure and show only listed installed prices and totals.',
      scope: 'Sales',
      sourceRole: 'Research',
      reason: 'Prevented Price check send-backs across recent solar + battery quote drafts.',
      proposedAt: '1 h ago'
    }
  ],
  schedules: [
    {
      id: 'bf-sch-1',
      name: 'Daily quote SLA sweep',
      cadence: 'Weekdays 8:00 AM',
      cron: '0 8 * * 1-5',
      does: 'Flags Bayside homeowner inquiries waiting more than 4 business hours without a quote draft.',
      deptSlug: 'sales',
      nextRun: 'Tomorrow 08:00',
      lastRun: 'Today 08:00',
      activeByDefault: true
    },
    {
      id: 'bf-sch-2',
      name: 'Permit & weekday visit check',
      cadence: 'Mon & Thu 9:00 AM',
      cron: '0 9 * * 1,4',
      does: 'Audits battery notices, building permits, and grid connection approvals, rolling weekend targets to weekdays.',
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
      does: 'Lists approved solar quotes with unpaid 30% deposit invoices (such as INV-2043) as owner review notes.',
      deptSlug: 'finance',
      nextRun: 'Fri 15:00',
      lastRun: 'Last Fri',
      activeByDefault: true
    },
    {
      id: 'bf-sch-4',
      name: 'Weekly spotlight queue',
      cadence: 'Tuesdays 10:00 AM',
      cron: '0 10 * * 2',
      does: 'Runs Post scheduler privacy, promise, and character-length checks on completed 5-star review drafts.',
      deptSlug: 'marketing',
      nextRun: 'Tue 10:00',
      lastRun: 'Last Tue',
      activeByDefault: true
    },
    {
      id: 'bf-sch-5',
      name: '14-day check-in & warranty reminders',
      cadence: 'Monthly 1st at 10:00 AM',
      cron: '0 10 1 * *',
      does: 'Schedules 14-day post-install check-ins and recalculates 5y hybrid inverter, 10y battery, and 25y panel warranty reminders.',
      deptSlug: 'customer-care',
      nextRun: 'Feb 1 10:00',
      lastRun: 'Jan 1',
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
      description: 'Blocks quotes below $7,900 solar or $9,800 battery list prices and sends drafts back automatically.',
      scope: 'Sales',
      defaultOn: true,
      locked: true
    },
    {
      id: 'bf-gov-privacy',
      label: 'Redact surnames & addresses in marketing',
      description: 'Strips surnames and street addresses from Bayside spotlight posts before approval.',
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
      ruleName: 'Battery & solar price check (last 14d)',
      deptName: 'Sales',
      passed: 48,
      total: 48,
      caughtBeforeApproval: 3,
      note: 'Last 14 days: 100% caught stray $8,200 battery quotes'
    },
    {
      id: 'bf-ev-2',
      ruleName: 'Parts & battery module match (last 14d)',
      deptName: 'Operations',
      passed: 34,
      total: 34,
      caughtBeforeApproval: 2,
      note: 'Last 14 days: flagged 5 kWh battery module shortfall'
    },
    {
      id: 'bf-ev-3',
      ruleName: '30% deposit math & due dates (last 14d)',
      deptName: 'Finance',
      passed: 29,
      total: 29,
      caughtBeforeApproval: 1,
      note: 'Last 14 days: exact $0.00 rounding variance'
    },
    {
      id: 'bf-ev-4',
      ruleName: 'Bayside address privacy filter (last 14d)',
      deptName: 'Marketing',
      passed: 22,
      total: 22,
      caughtBeforeApproval: 2,
      note: 'Last 14 days: zero surnames or street addresses leaked'
    },
    {
      id: 'bf-ev-5',
      ruleName: 'Warranty term citation check (last 14d)',
      deptName: 'Customer care',
      passed: 41,
      total: 41,
      caughtBeforeApproval: 1,
      note: 'Last 14 days: matches 5y / 10y / 25y warranty guide'
    }
  ],
  askPresets: [
    {
      id: 'bf-ask-1',
      question: "Why was Dana Whitlock's battery quote sent back?",
      answeredBy: 'Price check + Brain Layer 1',
      answer:
        "Dana Whitlock's Sales draft 1 listed the 10 kWh battery at the neighbour's $8,200 figure instead of the $9,800 list price. Price check caught the mismatch under Owner Rule 'Battery price floor', sent draft 1 back, and draft 2 corrected quote BF-1042 to 6.6 kW solar ($7,900) + 10 kWh battery ($9,800) = $17,700 before pausing for your approval.",
      citedLayers: [
        'Owner Rule: Battery price floor',
        'Client Index: Dana Whitlock',
        'Already Reported: quote-dana-battery-mismatch'
      ],
      ruleChecks: ['Price floor $9,800 enforced', '5/5 price checks passed on draft 2', 'Approval gate held'],
      relatedTaskId: 'sales-dana'
    },
    {
      id: 'bf-ask-2',
      question: 'Why is Dana Whitlock’s site visit proposed for Wednesday 13 January 2027?',
      answeredBy: 'Crew notes + Brain Layer 1',
      answer:
        'Parts ordering flagged 1 short Battery module, 5 kWh (need 2, in stock 1) arriving January 6. Permit reminders set Battery installation notice (2026-12-30), Building permit (2027-01-04), and Grid connection approval (Fri 2027-01-08). Site visit booking skipped booked weekdays Mon Jan 11 and Tue Jan 12 and proposed Wed Jan 13.',
      citedLayers: ['Owner Rule: Weekday permit & visit scheduling', 'Learned Memory: Grid connection weekdays'],
      ruleChecks: ['Battery arrival buffer passed', 'Weekday calendar check passed'],
      relatedTaskId: 'ops-dana'
    },
    {
      id: 'bf-ask-3',
      question: 'Can Marketing publish homeowner surnames or street addresses in spotlight posts?',
      answeredBy: 'Post scheduler + Governance',
      answer:
        'No. Learned Memory prohibits including exact surnames or street addresses in Bayside spotlight drafts, and Post scheduler verifies privacy, banned savings promises, and length before any post reaches owner review.',
      citedLayers: ['Learned Memory: No surnames or addresses', 'Already Reported: bayside-spotlight-privacy'],
      ruleChecks: ['Address privacy filter active', 'Draft-only approval enforced'],
      relatedTaskId: 'mkt-dana'
    }
  ]
}
