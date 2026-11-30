---
stage: impact
items:
  - id: A1
    metrics:
      - {name: Leads saved, low: 3, high: 6, unit: leads_month, basis: S1}
      - {name: Office time saved, low: 3, high: 5, unit: hours_week, basis: assumption}
    effort_hours: {low: 8, high: 14}
    payback_weeks: {low: 4, high: 10}
    impact: 4
    effort: 2
  - id: A2
    metrics:
      - {name: Quote writing time saved, low: 4, high: 7, unit: hours_week, basis: S2}
    effort_hours: {low: 16, high: 28}
    payback_weeks: {low: 8, high: 16}
    impact: 3
    effort: 4
selected: [A1]
---
# Impact

A1 is quick to build and recovers leads that go cold today. A2 saves more hours but needs the Jobber integration. A1 was picked at Gate 2.
