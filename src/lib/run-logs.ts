/**
 * The "last run" log on each Selected Work card (2026-12-20).
 *
 * Timed entries come from real test runs of the sample-client builds on
 * 20 Dec 2026: n8n executions 169800-169803 and 169826, and Make execution
 * aeacaa3f… for Order Stock Check. Each time is when that step finished,
 * counted from the trigger, read from the run's own node timings. Pinned
 * sample data (Apollo search in prospecting) is left out rather than timed.
 *
 * Builds that could not be re-run that day (a Gmail trigger, a CV upload, a
 * phone call, a labelled email, Zapier's history) list their steps without
 * times; never invent a time for them. Re-run one and add `ranOn`/`total`/`t`
 * to promote it. n8n keeps runs 90 days (EXECUTIONS_DATA_MAX_AGE=2160).
 */

/** `t`: seconds after the trigger when the step finished; omitted when untimed. */
export type RunStep = {
  label: string
  t?: number
}

/** `ranOn`: ISO date of the test run; omitted for untimed logs. */
export type RunLog = {
  steps: RunStep[]
  ranOn?: string

  /** Seconds, trigger to the end of the run, which can be after the last step listed. */
  total?: number

  /** What one run handled, e.g. "3 orders". */
  scope?: string
}

export const RUN_LOGS: Record<string, RunLog> = {
  'solar-lead-scoring-follow-up': {
    ranOn: '2026-12-20',
    total: 21.3,
    scope: '1 enquiry',
    steps: [
      { t: 0.2, label: 'Enquiry in, instant reply' },
      { t: 3.0, label: 'Checked for an existing lead' },
      { t: 10.1, label: 'Read by AI, scored by the rules' },
      { t: 11.2, label: 'Rep assigned' },
      { t: 16.9, label: 'Personal reply sent, rep alerted' }
    ]
  },
  'hotel-employee-onboarding': {
    ranOn: '2026-12-20',
    total: 30.4,
    scope: '1 new hire',
    steps: [
      { t: 0.1, label: 'Plan built for the role' },
      { t: 4.6, label: 'Folder and employee record made' },
      { t: 6.4, label: 'Orientation booked, IT told' },
      { t: 7.1, label: 'Welcome email sent' },
      { t: 30.4, label: 'Tasks and document checklist saved' }
    ]
  },
  'ai-unpaid-invoice-reminders': {
    ranOn: '2026-12-20',
    total: 77.2,
    scope: '15 reminders',
    steps: [
      { t: 5.9, label: 'Unpaid invoices from QuickBooks' },
      { t: 9.5, label: 'Policy decided who to remind' },
      { t: 14.2, label: 'Owner warned before a final notice' },
      { t: 45.4, label: 'Each email written by AI' },
      { t: 57.3, label: 'Sent and recorded' }
    ]
  },
  'ai-prospecting-apollo': {
    ranOn: '2026-12-20',
    total: 12.8,
    scope: '1 prospect',
    steps: [
      { t: 2.4, label: 'Known prospects skipped' },
      { t: 2.9, label: 'Company website read' },
      { t: 9.6, label: 'Researched, email drafted by AI' },
      { t: 12.4, label: 'Added to the review sheet' },
      { t: 12.8, label: 'Review digest in Slack' }
    ]
  },
  'ai-customer-support-agent': {
    ranOn: '2026-12-20',
    total: 12.0,
    scope: '1 message',
    steps: [
      { t: 1.2, label: 'Checked for an open handover' },
      { t: 5.5, label: 'Customer details saved' },
      { t: 8.7, label: 'Order looked up' },
      { t: 10.8, label: 'Answer written' },
      { t: 12.0, label: 'Sent and logged' }
    ]
  },
  'order-stock-check': {
    ranOn: '2026-12-20',
    total: 1.5,
    scope: '3 orders',
    steps: [
      { t: 0.5, label: 'New orders read' },
      { t: 0.7, label: 'Stock looked up' },
      { t: 0.9, label: 'Reserved, or put on hold' },
      { t: 1.4, label: 'Customers emailed' },
      { t: 1.5, label: 'Operations alerted in Slack' }
    ]
  },
  'ai-invoice-processing-approval': {
    steps: [
      { label: 'Invoice email in' },
      { label: 'Duplicate check, read by AI' },
      { label: 'Matched to PO and delivery' },
      { label: 'Approved in Slack by a person' },
      { label: 'Bill added to QuickBooks' }
    ]
  },
  'hr-evaluation-assistant': {
    steps: [
      { label: 'Application in, CV filed' },
      { label: 'Scored against the role' },
      { label: 'Shortlisted or declined' },
      { label: 'Personal invite sent' },
      { label: 'Interview booked' }
    ]
  },
  'ai-appointment-setter': {
    steps: [
      { label: 'Caller asks for a time' },
      { label: 'Calendar checked' },
      { label: 'Booked, moved or cancelled' },
      { label: 'Confirmed on the call' },
      { label: 'Result saved in Airtable' }
    ]
  },
  'gmail-attachment-filing': {
    steps: [
      { label: 'Email labelled To File' },
      { label: 'Real attachments kept' },
      { label: 'Each file named by AI' },
      { label: 'Filed in Drive, logged' },
      { label: 'Receipt to the sender' }
    ]
  },
  'airtable-crm-lead-engagement': {
    steps: [
      { label: 'Client card changes stage' },
      { label: 'Only new stages pass' },
      { label: 'Stage claimed once' },
      { label: 'Folder, emails or nudge' },
      { label: 'Failed steps retried, then alert' }
    ]
  },
  'ai-content-repurposing': {
    steps: [
      { label: 'New link in the sheet' },
      { label: 'Article read, repeats skipped' },
      { label: 'Four drafts written by AI' },
      { label: 'Approved in the sheet by a person' },
      { label: 'Saved to Buffer and Gmail' }
    ]
  },
  'ai-meeting-notes-sops': {
    steps: [
      { label: 'Transcript dropped in Drive' },
      { label: 'Notes and actions written by AI' },
      { label: 'Edited and approved by a person' },
      { label: 'Saved as a Google Doc' },
      { label: 'Tasks in ClickUp, summary in Slack' }
    ]
  },
  'weekly-business-report': {
    steps: [
      { label: 'Last week picked, repeats skipped' },
      { label: 'Sales, jobs and ads collected' },
      { label: 'Rules do the math, AI writes' },
      { label: 'Approved by the owner' },
      { label: 'Sent in Slack and by email' }
    ]
  },
  'ai-review-replies': {
    steps: [
      { label: 'New reviews found' },
      { label: 'Reply drafted, promises removed' },
      { label: 'Normal or urgent alert in Slack' },
      { label: 'Approved by the owner' },
      { label: 'Checked again, saved and logged' }
    ]
  },
  'ai-proposal-builder': {
    steps: [
      { label: 'Notes in from the form' },
      { label: 'Items picked, prices looked up' },
      { label: 'Three options in a Google Doc' },
      { label: 'Approved by the owner' },
      { label: 'PDF in a Gmail draft' }
    ]
  }
}

export const formatRunDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC'
  })
