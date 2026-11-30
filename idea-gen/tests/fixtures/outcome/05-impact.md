---
stage: impact
items:
- id: A1
  usd_month:
    low: 3440
    high: 7525
    calc: 'low: 8 recovered leads/wk x 4.3 wk x 0.25 close x $400 ticket = $3,440;
      high: 10 x 4.3 x 0.35 x $500 = $7,525'
    basis: S1, S4
  effort_hours:
    low: 8
    high: 14
  run_cost_usd_month:
    low: 20
    high: 30
  challenge:
    changes:
    - Cut the low case from 10 to 8 recovered leads a week, because the owner already
      picks up about two calls a day
  payback_weeks:
    low: 0.18
    high: 1.07
  outcome_per_hour: 498.41
  rank: 1
- id: A2
  usd_month:
    low: 206
    high: 697
    calc: 'low: 1.2 h/wk saved (75% of the 1.6 h typed twice) x 4.3 x $40 = $206;
      high: 2.7 h x 4.3 x $60 = $697'
    basis: 'assumption: 8 minutes of re-typing per booked job, 12 to 20 booked jobs
      a week'
  effort_hours:
    low: 16
    high: 28
  run_cost_usd_month:
    low: 10
    high: 15
  challenge:
    no_change_reason: The numbers rest on the owner's own count of jobs and minutes,
      and the low case already assumes a quarter of the typing stays
  payback_weeks:
    low: 4.03
    high: 38.09
  outcome_per_hour: 20.52
  rank: 3
- id: A3
  usd_month:
    low: 430
    high: 1290
    calc: 'low: 0.5 no-shows avoided/wk x 4.3 x 0.5 slot not refilled x $400 = $430;
      high: 1.2 x 4.3 x 0.5 x $500 = $1,290'
    basis: S15, S22
  effort_hours:
    low: 10
    high: 16
  run_cost_usd_month:
    low: 5
    high: 10
  challenge:
    changes:
    - Dropped the claim that every reminder prevents a no-show; the low case now avoids
      half a no-show a week
  payback_weeks:
    low: 1.35
    high: 9.9
  outcome_per_hour: 66.15
  rank: 2
selected:
- A1
- A3
---
# Impact

A1 recovers the calls that ring out while the owner is on a job, and is worth the most per build hour. A2 saves the double entry, a small but steady gain. A3 cuts late cancellations with a day-before reminder. The reviewer lowered the A1 and A3 low cases.

<!-- ranking -->
| Rank | Automation | Value $/month | Build hours | Payback weeks | $/month per build hour |
|---|---|---|---|---|---|
| 1 | A1 | 3440-7525 | 8-14 | 0.18-1.07 | 498.41 |
| 2 | A3 | 430-1290 | 10-16 | 1.35-9.9 | 66.15 |
| 3 | A2 | 206-697 | 16-28 | 4.03-38.09 | 20.52 |
