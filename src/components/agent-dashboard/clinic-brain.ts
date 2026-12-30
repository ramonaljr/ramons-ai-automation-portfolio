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
      rule: 'Enforce a mandatory 15-minute sterilization buffer between every Chair 1-3 booking. Never double-book slots.',
      category: 'Scheduling',
      locked: true
    },
    {
      id: 'kc-rule-3',
      title: 'RA 10173 Data Privacy protection',
      rule: 'Never send patient photos, treatment notes, or HMO member numbers in unapproved messages or external tools.',
      category: 'Privacy',
      locked: true
    }
  ],
  clientIndex: [
    {
      id: 'kc-cli-1',
      name: 'Camille Reyes',
      tag: 'Intake triage',
      summary: 'WhatsApp inquiry for scaling + consultation; clinical safety guardrail escalated symptom check.',
      preference: 'WhatsApp afternoon replies (1:00 PM-5:00 PM)',
      updatedAt: 'Today 10:15'
    },
    {
      id: 'kc-cli-2',
      name: 'Miguel Tan',
      tag: 'Chair 2 booked',
      summary: 'Crown prep scheduled with 15-min sterilization buffer verified before and after slot.',
      preference: 'Prefers SMS reminder 24h prior',
      updatedAt: 'Today 09:30'
    },
    {
      id: 'kc-cli-3',
      name: 'Tricia Lim',
      tag: 'Maxicare HMO',
      summary: 'Pending LOA verification code against BGC rate card before procedure billing.',
      preference: 'Email itemized receipt',
      updatedAt: 'Today 09:05'
    }
  ],
  alreadyReported: [
    {
      id: 'kc-rep-1',
      eventKey: 'intake-camille-redflag',
      summary: 'Escalated Camille Reyes symptom note to Dr. Bianca Santos before drafting reply.',
      reportedBy: 'Clinical safety check',
      reportedAt: '8 min ago',
      status: 'Held'
    },
    {
      id: 'kc-rep-2',
      eventKey: 'hmo-tricia-loa-hold',
      summary: 'Held billing draft for Tricia Lim until Maxicare LOA reference number is verified.',
      reportedBy: 'HMO LOA check',
      reportedAt: '35 min ago',
      status: 'Held'
    },
    {
      id: 'kc-rep-3',
      eventKey: 'inv-lot-expiry-warn',
      summary: 'Flagged anesthetic lot nearing 30-day expiry window in BGC treatment room.',
      reportedBy: 'Lot expiry check',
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
      text: 'Aesthetics consultations require Chair 3 lighting setup plus consent form checklist 1 day prior.',
      scope: 'Scheduling',
      sourceRole: 'Booking writer',
      savedAt: '5 days ago',
      confidence: 'Verified'
    },
    {
      id: 'kc-mem-3',
      text: 'Escalate any post-op pain report above 6/10 directly to Dr. Bianca Santos.',
      scope: 'Post-Care',
      sourceRole: 'Dr. Bianca Santos',
      savedAt: '1 week ago',
      confidence: 'Pinned'
    }
  ],
  proposedMemories: [
    {
      id: 'kc-prop-1',
      text: 'Saturday morning slots for Chair 1 fill 3 days faster; send waitlist reminders every Wednesday afternoon.',
      scope: 'Scheduling',
      sourceRole: 'Booking writer',
      reason: 'Noticed across 4 consecutive weekly schedule reviews.',
      proposedAt: '24 min ago'
    },
    {
      id: 'kc-prop-2',
      text: 'Patients inquiring about whitening often ask for sensitivity aftercare instructions before booking.',
      scope: 'Intake',
      sourceRole: 'Triage writer',
      reason: 'Appeared in 5 WhatsApp threads this week.',
      proposedAt: '1 h ago'
    }
  ],
  schedules: [
    {
      id: 'kc-sch-1',
      name: 'Daily Chair 1-3 appointment reminders',
      cadence: 'Daily 9:00 AM',
      cron: '0 9 * * *',
      does: 'Drafts next-day WhatsApp/SMS reminders while verifying 15-min sterilization buffers.',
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
      does: 'Checks clinical supplies inside the 30-day expiry window and drafts reorder notes.',
      deptSlug: 'inventory',
      nextRun: 'Mon 07:00',
      lastRun: 'This Mon',
      activeByDefault: true
    },
    {
      id: 'kc-sch-4',
      name: 'Post-visit 48h aftercare check-in',
      cadence: 'Daily 4:00 PM',
      cron: '0 16 * * *',
      does: 'Drafts gentle post-procedure check-in messages for patients seen 48 hours ago.',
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
      scope: 'Intake',
      defaultOn: true,
      locked: true
    },
    {
      id: 'kc-gov-buffer',
      label: 'Mandatory 15-min sterilization buffer',
      description: 'Blocks back-to-back bookings across Chair 1-3 without sterilization gaps.',
      scope: 'Scheduling',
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
      ruleName: 'Clinical safety escalation',
      deptName: 'Patient Intake & Triage',
      passed: 39,
      total: 39,
      caughtBeforeApproval: 3,
      note: 'Zero unreviewed symptom replies drafted'
    },
    {
      id: 'kc-ev-2',
      ruleName: '15-min sterilization buffer check',
      deptName: 'Scheduling',
      passed: 46,
      total: 46,
      caughtBeforeApproval: 2,
      note: 'All Chair 1-3 bookings protected'
    },
    {
      id: 'kc-ev-3',
      ruleName: 'Maxicare HMO LOA match',
      deptName: 'Billing & HMO',
      passed: 28,
      total: 28,
      caughtBeforeApproval: 2,
      note: 'Exact procedure codes checked'
    },
    {
      id: 'kc-ev-4',
      ruleName: 'RA 10173 privacy screen',
      deptName: 'Post-Care',
      passed: 33,
      total: 33,
      caughtBeforeApproval: 1,
      note: 'Zero sensitive fields exposed'
    },
    {
      id: 'kc-ev-5',
      ruleName: 'Lot expiry 30-day audit',
      deptName: 'Inventory',
      passed: 19,
      total: 19,
      caughtBeforeApproval: 2,
      note: 'Expiring stock flagged before reorder'
    }
  ],
  askPresets: [
    {
      id: 'kc-ask-1',
      question: "Why was Camille Reyes's intake message held?",
      answeredBy: 'Clinical safety check + Owner Rule 1',
      answer:
        "Camille Reyes's inquiry included a symptom mention requiring dentist review. Under Owner Rule 1 ('Clinical escalation to Dr. Bianca Santos'), agents are blocked from diagnosing and paused the draft for Medical Director review.",
      citedLayers: ['Owner Rule: Clinical escalation', 'Client Index: Camille Reyes', 'Already Reported: intake-camille-redflag'],
      ruleChecks: ['No diagnosis generated', 'Escalated to Dr. Bianca Santos'],
      relatedTaskId: 'intake-camille'
    },
    {
      id: 'kc-ask-2',
      question: 'What scheduling rule protects Chair 1-3 turnovers?',
      answeredBy: 'Scheduling rule + Governance',
      answer:
        'A locked 15-minute sterilization buffer is enforced between every Chair 1-3 booking. Any proposed slot that overlaps a buffer window is rejected automatically before confirmation.',
      citedLayers: ['Owner Rule: 15-minute sterilization buffer', 'Governance: Mandatory buffer switch'],
      ruleChecks: ['Zero double-bookings', 'Buffer enforced on all chairs'],
      relatedTaskId: 'sched-miguel'
    },
    {
      id: 'kc-ask-3',
      question: 'What is required before submitting a Maxicare HMO claim?',
      answeredBy: 'Billing writer + Learned Memory',
      answer:
        'A verified LOA reference number, exact procedure code, and dentist PRC license reference must be confirmed before Billing releases the HMO draft.',
      citedLayers: ['Learned Memory: Maxicare HMO LOA', 'Already Reported: hmo-tricia-loa-hold'],
      ruleChecks: ['LOA gate active', 'Rate card match verified'],
      relatedTaskId: 'bill-tricia'
    }
  ]
}
