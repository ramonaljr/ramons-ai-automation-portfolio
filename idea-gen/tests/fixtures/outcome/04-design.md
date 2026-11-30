---
stage: design
automations:
  - id: A1
    fixes: [L1]
    moves:
      - {kpi: answered leads %, delta: {low: 12, high: 18, unit: pct}, basis: "S1, S4"}
    new_tools:
      - {name: Twilio, usd_month: 20}
    future_steps:
      - {id: M1, lane: Customer, label: Calls and nobody picks up, tool: Phone, minutes: 1, pain: false, automated: false}
      - {id: M2, lane: Customer, label: Gets an instant text-back, tool: Twilio, minutes: 0, pain: false, automated: true, spec_steps: [s1]}
      - {id: M3, lane: Owner, label: Owner gets a text with the number, tool: Twilio, minutes: 0, pain: false, automated: true, spec_steps: [s2]}
      - {id: M4, lane: Owner, label: Calls back between jobs, tool: Mobile phone, minutes: 5, pain: false, automated: false}
    human_steps:
      - Owner calls back or replies to the text between jobs
    tools: [Twilio (about $20/month), Mobile phone (already in intake)]
    spec:
      name: Missed-call text-back
      trigger: {kind: webhook, name: Missed call, config: {path: missed-call}}
      steps:
        - {id: s1, kind: sms_send, name: Text the caller, config: {from: "{{fill_in:business number}}", to: "{{ $json.caller }}", body: "Sorry we missed your call, we are on a job. Reply with your address and the problem and we will call you back within the hour."}, next: [s2]}
        - {id: s2, kind: sms_send, name: Tell the owner, config: {from: "{{fill_in:business number}}", to: "{{fill_in:owner phone}}", body: "Missed call from {{ $json.caller }}. Texted them back."}}
  - id: A2
    fixes: [L2]
    moves:
      - {kpi: booked jobs per week, delta: {low: 0, high: 1, unit: jobs_week}, basis: "assumption: no re-typing frees about two hours a week, and a few more booked jobs follow"}
    future_steps:
      - {id: M1, lane: Customer, label: Leaves a voicemail or fills the form, tool: Phone / website form, minutes: 3, pain: false, automated: false}
      - {id: M2, lane: Office person, label: Job details pulled from the message, tool: Claude, minutes: 0, pain: false, automated: true, spec_steps: [s1]}
      - {id: M3, lane: Office person, label: Job is created in Jobber, tool: Jobber, minutes: 0, pain: false, automated: true, spec_steps: [s2]}
      - {id: M4, lane: Office person, label: Checks the job and offers a slot, tool: Jobber, minutes: 3, pain: false, automated: false}
    human_steps:
      - Office person checks each new job and offers a slot
    tools: [Claude API (about $10/month), Jobber (already in intake)]
    new_tools:
      - {name: Claude API, usd_month: 10}
    spec:
      name: Voicemail to Jobber job
      trigger: {kind: email_in, name: Voicemail transcript, config: {mailbox: "{{fill_in:voicemail mailbox}}"}}
      steps:
        - {id: s1, kind: ai, name: Pull out the job details, config: {prompt: "Read the voicemail transcript and pull out the caller name, phone number, address and the plumbing problem.", json_keys: [name, phone, address, problem]}, next: [s2]}
        - {id: s2, kind: http, name: Create the Jobber job, config: {method: POST, url: "{{fill_in:Jobber API URL}}", body: {client: "{{ $json.name }}", phone: "{{ $json.phone }}", address: "{{ $json.address }}", description: "{{ $json.problem }}"}}}
  - id: A3
    fixes: [L3]
    moves:
      - {kpi: booked jobs per week, delta: {low: 0.5, high: 1.5, unit: jobs_week}, basis: "S15, S22"}
    future_steps:
      - {id: M1, lane: Office person, label: Job sits on the calendar, tool: Google Calendar, minutes: 0, pain: false, automated: false}
      - {id: M2, lane: Customer, label: Gets a reminder text the day before, tool: Twilio, minutes: 0, pain: false, automated: true, spec_steps: [s1, s2]}
      - {id: M3, lane: Customer, label: Replies to confirm or cancel, tool: Phone, minutes: 1, pain: false, automated: false}
    human_steps:
      - Office person refills a cancelled slot
    tools: [Twilio (already counted in A1), Google Calendar (already in intake)]
    spec:
      name: Day-before job reminders
      trigger: {kind: schedule, name: Every afternoon, config: {cron: "0 15 * * *"}}
      steps:
        - {id: s1, kind: http, name: Get tomorrow's jobs, config: {method: GET, url: "{{fill_in:Jobber API URL}}"}, next: [s2]}
        - {id: s2, kind: sms_send, name: Text the reminder, config: {from: "{{fill_in:business number}}", to: "{{ $json.phone }}", body: "Reminder: your plumber is booked for tomorrow. Reply YES to confirm or CALL if you need to move it."}}
---
# Design

A1 texts every missed caller straight away and tells the owner, so a call that rings out while the owner is on a job still gets an answer within seconds. A2 turns a voicemail into a Jobber job so nothing is typed twice. A3 sends a reminder the day before each job so fewer booked customers do not show.
