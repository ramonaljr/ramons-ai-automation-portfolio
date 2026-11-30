---
stage: briefs
items:
  - id: A1
    summary: Every new lead gets a reply within a minute. An AI step sorts emergencies from routine requests, texts the on-call plumber for emergencies and queues the rest, with a drafted reply, for the office.
    kpis:
      - Median time to first reply under 5 minutes
      - Share of leads that get a reply within an hour above 95 percent
      - Leads lost to slow replies down by half within 8 weeks
    risks:
      - The AI mislabels an emergency as routine, so keep a human check and a keyword override for words like flood or gas
      - Texting customers needs consent wording and an opt-out line
    build_outline:
      - Create the intake webhook and point the web form and missed-call forwarding at it
      - Write the triage prompt and test it on 30 past leads
      - Add the emergency branch that texts the on-call plumber
      - Add the Slack queue for routine leads and a morning review of the log
---
# Brief: Instant lead triage
