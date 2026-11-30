---
stage: problems
items:
  - id: P1
    problem: New leads wait hours for a first reply, and urgent calls sit in the same queue as quote requests.
    steps: [M2]
    root_cause: The only person who logs leads is also on the phone or on site, and nothing sorts emergencies from routine requests.
    cost: {low: 4, high: 8, unit: leads_month, basis: S1}
  - id: P2
    problem: Quotes go out two or more days after the site visit and eat evenings.
    steps: [M4]
    root_cause: Each quote is typed from scratch from photos and notes instead of from a template filled by the visit data.
    cost: {low: 5, high: 9, unit: hours_week, basis: S2}
  - id: P3
    problem: Sent quotes are rarely followed up, so open quotes quietly expire.
    steps: [M5]
    root_cause: Follow-up depends on someone remembering to call; there is no reminder or sequence.
    cost: {low: 2, high: 5, unit: leads_month, basis: assumption}
selected: [P1, P2]
---
# Problems

Three problems found on the map. P1 and P2 were picked at Gate 1; P3 is parked for later.
