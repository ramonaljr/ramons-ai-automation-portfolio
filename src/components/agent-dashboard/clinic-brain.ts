import type { DemoBrainPack } from './types'

export const CLINIC_BRAIN: DemoBrainPack = {
  summary:
    'The 5-layer Hermes memory powering Kalinaw Dental & Aesthetics (BGC): Medical Director Rules, Patient Index, Already Reported log, Learned Clinical Ops Memories, and Proposed Memories awaiting approval.',
  ownerRules: [
    {
      id: 'kc-rule-1',
      title: 'Clinical escalation to Dr. Bianca Santos',
      rule: 'Never diagnose symptoms or prescribe medication. Escalate red-flag swelling, fever, or adverse reactions directly to Dr. Bianca Santos.',
      category: 'Clinical Safety',
      locked: true
    },
    {
      id: 'kc-rule-2',
      title: '15-minute sterilization buffer',
      rule: 'Enforce a mandatory 15-minute sterilization buffer between every Chair 1-2 booking. Never double-book slots.',
      category: 'Scheduling',
      locked: true
    },
    {
      id: 'kc-rule-3',
      title: 'RA 10173 Data Privacy protection',
      rule: 'Never send patient photos, treatment notes, or HMO member numbers in unapproved messages or external tools.',
      category: 'Privacy',
      locked: true
    },
    {
      id: 'kc-rule-4',
      title: 'QBO read-only & FEFO expiry parity',
      rule: 'Keep QuickBooks Online read-only with no auto-posted invoices or auto-ordered POs. Quarantine <30d lots and flag <60d lots USE_FIRST (FEFO) before any reorder.',
      category: 'Billing & Inventory',
      locked: false
    }
  ],
  clientIndex: [
    {
      id: 'kc-cli-1',
      name: 'Camille Reyes',
      tag: 'Intake & Maxicare HMO',
      summary: 'Lower-right molar cold sensitivity + 500mg amoxicillin question + porcelain veneers (intake-camille). Verified Maxicare LOA-MAX-2026-0914 (₱4,000 applied, ₱11,200 net, ₱1,000 cap left) linked to bill-camille.',
      preference: 'WhatsApp afternoon replies (+63 917 000 0101); Gmail itemized statement',
      updatedAt: 'Today 10:15'
    },
    {
      id: 'kc-cli-2',
      name: 'Miguel Soriano',
      tag: 'Chair 2 booked',
      summary: 'Consult + OPG + oral prophylaxis scheduled Thu 10:00-11:00 AM with 15-min sterilization buffer verified before and after slot (sched-miguel).',
      preference: 'WhatsApp reminder 24h prior (+63 917 000 0102)',
      updatedAt: 'Today 09:30'
    },
    {
      id: 'kc-cli-3',
      name: 'Tricia Lim',
      tag: 'Whitening aftercare',
      summary: 'Completed in-office whitening with zero sensitivity; white-diet reminder queued and 6-month recall logged for 2027-06-21 (care-tricia).',
      preference: 'WhatsApp aftercare check-in (+63 917 000 0105)',
      updatedAt: 'Today 10:45'
    },
    {
      id: 'kc-cli-4',
      name: 'Paolo Enriquez',
      tag: 'Self-pay & 5/5 CSAT',
      summary: 'Self-pay oral prophylaxis receipt (₱2,500 VAT-exempt, bill-paolo) and 24h post-visit check-in noting mild cold sensitivity and 5/5 CSAT (care-paolo).',
      preference: 'WhatsApp check-ins (+63 917 000 0103); Gmail receipt',
      updatedAt: 'Today 10:20'
    },
    {
      id: 'kc-cli-5',
      name: 'Andrea Velasco',
      tag: 'Chair 1 booked',
      summary: 'Approved prophylaxis & whitening fee quote (intake-andrea) and Chair 1 Fri 2:00-3:15 PM slot hold with 15-min sterilization buffer (sched-andrea).',
      preference: 'WhatsApp confirmation (+63 917 000 0104)',
      updatedAt: 'Today 09:40'
    }
  ],
  alreadyReported: [
    {
      id: 'kc-rep-1',
      eventKey: 'intake-camille-redflag',
      summary: 'Draft 1 for Camille Reyes rejected (4 violations: diagnosis, 500mg amoxicillin, permanent guarantee, ₱15,000 typo). Draft 2 passed with ₱18,500/tooth (+12% VAT) and RA 10173 notice.',
      reportedBy: 'Clinical guard',
      reportedAt: '8 min ago',
      status: 'Held'
    },
    {
      id: 'kc-rep-2',
      eventKey: 'hmo-camille-loa-verified',
      summary: 'Verified Maxicare LOA-MAX-2026-0914 for Camille Reyes: ₱4,000 applied to ₱15,200 gross (₱11,200 patient balance, ₱1,000 annual cap left). QBO preview read-only.',
      reportedBy: 'HMO LOA check',
      reportedAt: '21 min ago',
      status: 'Logged'
    },
    {
      id: 'kc-rep-3',
      eventKey: 'inv-lot-expiry-warn',
      summary: 'Flagged Lidocaine lot LID-2025-11 exp 2027-01-14 (24d) as QUARANTINE and Whitening Gel lot WHT-2026-02 exp 2027-02-06 (47d) as USE_FIRST.',
      reportedBy: 'Expiry & quarantine check',
      reportedAt: 'Today 08:15',
      status: 'Logged'
    }
  ],
  learnedMemories: [
    {
      id: 'kc-mem-1',
      text: 'Maxicare HMO LOA requests for oral prophylaxis must include exact procedure code and dentist PRC license ref.',
      scope: 'Billing & HMO',
      sourceRole: 'Billing writer',
      savedAt: '2 days ago',
      confidence: 'Verified'
    },
    {
      id: 'kc-mem-2',
      text: 'Aesthetics consultations require Chair 1 or Chair 2 lighting setup plus consent form checklist 1 day prior.',
      scope: 'Appointment & Recall',
      sourceRole: 'Booking writer',
      savedAt: '5 days ago',
      confidence: 'Verified'
    },
    {
      id: 'kc-mem-3',
      text: 'Escalate any post-op pain report above 6/10 directly to Dr. Bianca Santos.',
      scope: 'Post-Visit Care',
      sourceRole: 'Dr. Bianca Santos',
      savedAt: '1 week ago',
      confidence: 'Pinned'
    }
  ],
  proposedMemories: [
    {
      id: 'kc-prop-1',
      text: 'Saturday morning slots for Chair 1 fill 3 days faster; send waitlist reminders every Wednesday afternoon.',
      scope: 'Appointment & Recall',
      sourceRole: 'Booking writer',
      reason: 'Noticed across 4 consecutive weekly schedule reviews.',
      proposedAt: '24 min ago'
    },
    {
      id: 'kc-prop-2',
      text: 'Patients inquiring about whitening often ask for sensitivity aftercare instructions before booking.',
      scope: 'Patient Intake & Triage',
      sourceRole: 'Triage writer',
      reason: 'Appeared in 5 WhatsApp threads this week.',
      proposedAt: '1 h ago'
    }
  ],
  schedules: [
    {
      id: 'kc-sch-1',
      name: 'Mon-Sat Chair 1-2 appointment reminders',
      cadence: 'Mon-Sat 9:00 AM',
      cron: '0 9 * * 1-6',
      does: 'Drafts next-day WhatsApp reminders while verifying 15-min sterilization buffers.',
      deptSlug: 'scheduling',
      nextRun: 'Tomorrow 09:00',
      lastRun: 'Today 09:00',
      activeByDefault: true
    },
    {
      id: 'kc-sch-2',
      name: 'Maxicare HMO LOA verification sweep',
      cadence: 'Weekdays 8:30 AM',
      cron: '30 8 * * 1-5',
      does: 'Lists upcoming HMO appointments missing verified LOA reference codes.',
      deptSlug: 'billing-hmo',
      nextRun: 'Tomorrow 08:30',
      lastRun: 'Today 08:30',
      activeByDefault: true
    },
    {
      id: 'kc-sch-3',
      name: 'Weekly lot-expiry & reorder audit',
      cadence: 'Mondays 7:00 AM',
      cron: '0 7 * * 1',
      does: 'Checks clinical supplies inside the 30-day/60-day expiry window and drafts FEFO reorder notes.',
      deptSlug: 'inventory',
      nextRun: 'Mon 07:00',
      lastRun: 'This Mon',
      activeByDefault: true
    },
    {
      id: 'kc-sch-4',
      name: 'Post-visit 24h & 7d WhatsApp check-in',
      cadence: 'Mon-Sat 4:00 PM',
      cron: '0 16 * * 1-6',
      does: 'Drafts gentle 24h and 7d WhatsApp post-procedure check-in messages for recent patients.',
      deptSlug: 'post-care',
      nextRun: 'Today 16:00',
      lastRun: 'Yesterday',
      activeByDefault: true
    }
  ],
  governanceSwitches: [
    {
      id: 'kc-gov-clinical',
      label: 'Clinical diagnosis blocker',
      description: 'Prevents AI agents from giving diagnoses or prescriptions without MD approval.',
      scope: 'Patient Intake & Triage',
      defaultOn: true,
      locked: true
    },
    {
      id: 'kc-gov-buffer',
      label: 'Mandatory 15-min sterilization buffer',
      description: 'Blocks back-to-back bookings across Chair 1-2 without sterilization gaps.',
      scope: 'Appointment & Recall',
      defaultOn: true,
      locked: true
    },
    {
      id: 'kc-gov-privacy',
      label: 'RA 10173 privacy guard',
      description: 'Redacts sensitive patient identifiers before drafts leave the workspace.',
      scope: 'Privacy',
      defaultOn: true,
      locked: true
    },
    {
      id: 'kc-gov-hmo',
      label: 'Require LOA code before billing',
      description: 'Holds Maxicare HMO billing drafts until LOA verification passes.',
      scope: 'Billing & HMO',
      defaultOn: true
    },
    {
      id: 'kc-gov-qbo-fefo',
      label: 'QBO read-only & no auto-PO lock',
      description: 'Keeps QuickBooks Online read-only and blocks automated supplier orders until FEFO and MD approval pass.',
      scope: 'Billing & Inventory',
      defaultOn: true
    },
    {
      id: 'kc-gov-memory',
      label: 'Auto-propose clinic memories',
      description: 'Lets agents suggest scheduling and aftercare facts in Layer 5 for review.',
      scope: 'Brain',
      defaultOn: true
    }
  ],
  evalMetrics: [
    {
      id: 'kc-ev-1',
      ruleName: 'Clinical safety & RA 10173 privacy screen',
      deptName: 'Patient Intake & Triage',
      passed: 36,
      total: 39,
      caughtBeforeApproval: 3,
      note: '14-day window: Draft 1 blocks caught zero unreviewed symptom or privacy leaks'
    },
    {
      id: 'kc-ev-2',
      ruleName: '15-min sterilization buffer check',
      deptName: 'Appointment & Recall',
      passed: 45,
      total: 46,
      caughtBeforeApproval: 1,
      note: '14-day window: all Chair 1-2 bookings protected'
    },
    {
      id: 'kc-ev-3',
      ruleName: 'Maxicare HMO LOA match',
      deptName: 'Billing & HMO',
      passed: 26,
      total: 28,
      caughtBeforeApproval: 2,
      note: '14-day window: exact procedure codes & VAT split checked'
    },
    {
      id: 'kc-ev-4',
      ruleName: 'Red-flag >6/10 pain escalation',
      deptName: 'Post-Visit Care',
      passed: 32,
      total: 33,
      caughtBeforeApproval: 1,
      note: '14-day window: routine sensitivity separated from urgent symptoms'
    },
    {
      id: 'kc-ev-5',
      ruleName: 'Lot expiry 30-day & 60-day FEFO audit',
      deptName: 'Inventory & Expiry',
      passed: 17,
      total: 19,
      caughtBeforeApproval: 2,
      note: '14-day window: expiring lots flagged before reorder'
    }
  ],
  askPresets: [
    {
      id: 'kc-ask-1',
      question: "Why was Camille Reyes's intake Draft 1 sent back?",
      answeredBy: 'Clinical guard + Owner Rule 1',
      answer:
        "Camille Reyes asked about lower-right molar cold sensitivity, 500mg amoxicillin, and porcelain veneers. Clinical guard sent Draft 1 back for 4 violations (diagnostic label, antibiotic advice, permanent guarantee, and ₱15,000 typo). Draft 2 cleared all gates with ₱18,500/tooth (+12% VAT) and RA 10173 consent, and pauses for Dr. Bianca Santos.",
      citedLayers: ['Owner Rule 1: Clinical escalation', 'Client Index: Camille Reyes', 'Already Reported: intake-camille-redflag'],
      ruleChecks: ['No diagnosis generated', 'Draft 2 passed 4 of 4 checks'],
      relatedTaskId: 'intake-camille'
    },
    {
      id: 'kc-ask-2',
      question: 'What scheduling rule protects Chair 1-2 turnovers?',
      answeredBy: 'Slot & turnover check + Owner Rule 2',
      answer:
        'A locked 15-minute sterilization buffer is enforced between every Chair 1-2 booking. Miguel Soriano (Chair 2, Thu 10:00-11:00 AM consult + OPG + prophylaxis) clears after the 08:30-09:45 AM block with a WhatsApp reminder staged.',
      citedLayers: ['Owner Rule 2: 15-minute sterilization buffer', 'Client Index: Miguel Soriano', 'Governance: Mandatory buffer switch'],
      ruleChecks: ['Zero double-bookings', 'Buffer enforced on Chairs 1 & 2'],
      relatedTaskId: 'sched-miguel'
    },
    {
      id: 'kc-ask-3',
      question: 'How was Maxicare LOA-MAX-2026-0914 applied to Camille Reyes?',
      answeredBy: 'Billing writer + Learned Memory',
      answer:
        'Maxicare LOA-MAX-2026-0914 (with procedure code and dentist PRC license ref) was verified and applied to Camille Reyes: ₱4,000 deducted from ₱15,200 gross (₱4,000 VAT-exempt + ₱10,000 whitening + ₱1,200 12% VAT), leaving ₱11,200 patient balance and ₱1,000 annual cap remaining. QuickBooks Online remains read-only.',
      citedLayers: ['Learned Memory: Maxicare HMO LOA', 'Already Reported: hmo-camille-loa-verified', 'Owner Rule 4: QBO read-only'],
      ruleChecks: ['LOA verified & applied', 'QBO preview read-only'],
      relatedTaskId: 'bill-camille'
    }
  ]
}
