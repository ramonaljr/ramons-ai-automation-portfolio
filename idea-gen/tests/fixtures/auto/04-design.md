---
stage: design
automations:
  - id: A1
    solves: [P1]
    future_steps:
      - {id: M1, lane: Customer, label: Calls or fills in web form, tool: Phone / website, minutes: 5, pain: false, automated: false}
      - {id: M2, lane: Office, label: AI triages and texts back, tool: Claude + Twilio, minutes: 0, pain: false, automated: true}
      - {id: M3, lane: Office, label: Emergency alert to on-call, tool: Slack, minutes: 0, pain: false, automated: true}
      - {id: M4, lane: Plumber, label: Site visit and measure, tool: Phone camera, minutes: 60, pain: false, automated: false}
    human_steps:
      - On-call plumber confirms emergency jobs by phone
      - Office reviews the triage log each morning
    tools: [Twilio, Claude, Slack, Google Sheets]
    spec:
      name: Instant lead triage
      trigger: {kind: webhook, name: New lead from web form or missed call, config: {path: new-lead}}
      steps:
        - {id: s1, kind: ai, name: Triage the lead, config: {prompt: "Classify the lead as emergency or routine and draft a short reply.", json_keys: [urgent, reply]}, next: [s2]}
        - {id: s2, kind: if, name: "Emergency?", config: {condition: "{{ $json.urgent }}"}, next: {true: [s3], false: [s4]}}
        - {id: s3, kind: sms_send, name: Text the on-call plumber, config: {from: "{{fill_in}}", to: "{{fill_in}}", body: "Emergency lead, call back now"}}
        - {id: s4, kind: slack_post, name: Queue for the office, config: {channel: "#leads", text: "New routine lead with a drafted reply"}}
  - id: A2
    solves: [P2]
    future_steps:
      - {id: M1, lane: Plumber, label: Site visit and measure, tool: Phone camera, minutes: 60, pain: false, automated: false}
      - {id: M2, lane: Office, label: Pull visit notes and prices, tool: Jobber API, minutes: 0, pain: false, automated: true}
      - {id: M3, lane: Office, label: Draft quote and email it to the office, tool: Claude + Gmail, minutes: 2, pain: false, automated: true}
    human_steps:
      - Office skims each drafted quote before it is sent to the customer
    tools: [Jobber, Gmail, Claude]
    spec:
      name: Same-day quote drafts
      trigger: {kind: schedule, name: Every evening, config: {cron: "0 18 * * 1-5"}}
      steps:
        - {id: s1, kind: http, name: "Fetch the day visit notes", config: {method: GET, url: "{{fill_in:visits API url}}"}, next: [s2]}
        - {id: s2, kind: ai, name: Draft the quote, config: {prompt: "Write a quote email from today's visit notes.", json_keys: [subject, body]}, next: [s3]}
        - {id: s3, kind: email_send, name: Email the draft to the office, config: {to: "{{fill_in:office reviewer email}}", subject: "{{ $json.subject }}", body: "{{ $json.body }}"}}
---
# Design

Two automations: A1 triages leads the moment they arrive and pages the on-call plumber for emergencies; A2 drafts quotes from the day's visit notes so they go out the same evening.
