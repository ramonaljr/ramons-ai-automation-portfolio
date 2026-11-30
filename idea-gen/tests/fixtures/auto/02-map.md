---
stage: map
lanes: [Customer, Office, Plumber]
steps:
  - {id: M1, lane: Customer, label: Calls or fills in web form, tool: Phone / website, minutes: 5, pain: false}
  - {id: M2, lane: Office, label: Log lead and call back, tool: Notebook + Google Sheets, minutes: 15, pain: true}
  - {id: M3, lane: Plumber, label: Site visit and measure, tool: Phone camera, minutes: 60, pain: false}
  - {id: M4, lane: Office, label: Write quote by hand, tool: Word template, minutes: 45, pain: true}
  - {id: M5, lane: Office, label: Chase the quote by phone, tool: Phone + email, minutes: 20, pain: true}
edges: [[M1, M2], [M2, M3], [M3, M4], [M4, M5]]
---
# Current process

A customer calls or fills in the web form. Whoever is in the office logs the lead and calls back, a plumber visits and measures, the quote is typed up by hand, and someone chases it a few days later. The three pain points are the callback, the hand-written quote and the chasing.
