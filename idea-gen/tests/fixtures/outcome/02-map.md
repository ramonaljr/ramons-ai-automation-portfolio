---
stage: map
lanes:
- Customer
- Owner
- Office person
steps:
- id: M1
  lane: Customer
  label: Calls or fills in the web form
  tool: Phone / website form
  minutes: 3
  pain: false
- id: M2
  lane: Owner
  label: Call rings out while on a job
  tool: Mobile phone
  minutes: 0
  wait_minutes: 240
  pain: true
- id: M3
  lane: Owner
  label: Plays voicemail and jots a note
  tool: Phone + notepad
  minutes: 5
  pain: true
- id: M4
  lane: Office person
  label: Calls back and asks about the job
  tool: Mobile phone
  minutes: 10
  pain: false
- id: M5
  lane: Office person
  label: Checks the calendar and offers a slot
  tool: Google Calendar
  minutes: 6
  pain: false
- id: M6
  lane: Office person
  label: Types the job into Jobber again
  tool: Jobber
  minutes: 8
  pain: true
- id: M7
  lane: Customer
  label: Confirms the slot or does not show
  tool: Phone
  minutes: 2
  wait_minutes: 1440
  pain: true
edges:
- - M1
  - M2
- - M2
  - M3
- - M3
  - M4
- - M4
  - M5
- - M5
  - M6
- - M6
  - M7
baseline:
- kpi: answered leads %
  direction: increase
  value:
    low: 67
    high: 70
    unit: pct
  basis: S1, S4
- kpi: booked jobs per week
  direction: increase
  value:
    low: 11
    high: 15
    unit: jobs_week
  basis: 'assumption: about 70 leads a week from intake volumes, 67-70% answered,
    25-30% of answered leads booked'
leaks:
- id: L1
  kpi: answered leads %
  steps:
  - M2
  - M3
  what: Calls that ring out while the owner is on a job are returned hours later,
    and some of those customers have already called the next company
  outcome_loss:
    low: 18
    high: 20
    unit: leads_week
  usd_month:
    low: 3870
    high: 7525
  calc: 'low: 18 missed leads/wk x 4.3 wk x 0.25 close rate x $400 ticket x 0.5 never
    call back = $3,870; high: 20 x 4.3 x 0.35 x $500 x 0.5 = $7,525'
  basis: S1, S4
- id: L2
  steps:
  - M6
  what: Every booked job is typed into Jobber a second time from the phone note
  outcome_loss:
    low: 1.6
    high: 2.7
    unit: hours_week
  usd_month:
    low: 275
    high: 697
  calc: 'low: 12 jobs x 8 min = 96 min = 1.6 h x 4.3 wk x $40 = $275; high: 20 jobs
    x 8 min = 160 min = 2.7 h x 4.3 wk x $60 = $697'
  basis: 'assumption: 8 minutes of re-typing per booked job at 12 to 20 booked jobs
    a week'
- id: L3
  kpi: booked jobs per week
  steps:
  - M7
  what: Booked customers cancel late or do not show, and the slot is only sometimes
    refilled
  outcome_loss:
    low: 0.7
    high: 1.75
    unit: no_shows_week
  usd_month:
    low: 602
    high: 1881
  calc: 'low: 14 jobs x 5% = 0.7 no-shows/wk x 4.3 wk x $400 x 0.5 slot not refilled
    = $602; high: 14 x 12.5% = 1.75 x 4.3 x $500 x 0.5 = $1,881'
  basis: S15, S22
economics:
  avg_ticket_usd:
    low: 400
    high: 500
    basis: 'intake: average job value is $450'
  close_rate:
    low: 0.25
    high: 0.35
    basis: 'assumption: share of answered leads that book a job, owner estimate'
  owner_hour_usd:
    low: 40
    high: 60
    basis: 'S3: the median plumber wage of $61,550 a year is about $30 an hour; owner
      time is valued above that'
proposed_targets:
- kpi: answered leads %
  target:
    low: 85
    high: 92
- kpi: booked jobs per week
  target:
    low: 14
    high: 18
targets:
- kpi: answered leads %
  unit: pct
  baseline:
    low: 67
    high: 70
  target:
    low: 85
    high: 92
- kpi: booked jobs per week
  unit: jobs_week
  baseline:
    low: 11
    high: 15
  target:
    low: 14
    high: 18
---
# Current process

A customer calls or fills in the web form. If the owner is under a sink the call rings out and the voicemail is played hours later, then the part-time office person calls back, checks the calendar and offers a slot, and types the job into Jobber a second time. A booked customer sometimes cancels late or does not show. The pain points are the unanswered call and slow voicemail, the double entry, and the late cancellation.
