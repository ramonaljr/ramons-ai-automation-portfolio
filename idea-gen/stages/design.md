# Automation stage 4 — Design

Input: `00-intake.md`, `02-map.md`, `03-problems.md` (only problems in its `selected` field). Output: `04-design.md`.

**Subagents:** one `thinker` per selected problem group (run in parallel when the problems are independent), each writing a draft of its automation to `<run folder>/design-<n>.md`; the orchestrator merges them into `04-design.md` (ids `A1`, `A2`, ... without gaps). Or a single `thinker` if there are 1 to 2 problems. The orchestrator checks each spec against the rules below; use a `checker` for format fixes. The subagent writes only the file named in its task.

Design **one automation per problem or tightly related group**, each solving only problems selected at Gate 1.

## Fields per automation
- `id`: `A1`, `A2`, ... unique.
- `solves`: non-empty list of selected `P#` ids.
- `future_steps`: 2 to 12 steps of the process AFTER automation, in the map format plus `automated: true|false`: `id` (`M1`...), `lane` (a lane that exists in `02-map.md`), `label` (at most 40 characters), `tool`, `minutes`, `pain`, `automated`. Steps no longer needing a person have `minutes: 0` or small.
- `human_steps`: list of strings, what a person still does (may be empty).
- `tools`: non-empty list of strings, the tools involved (prefer tools already in intake).
- `spec`: the workflow spec (below).

## The workflow spec
`spec` is a platform-neutral workflow that is later exported to n8n, Make and Zapier.

    name: <short title>
    trigger: {kind: <trigger kind>, name: <label>, config: {...}}
    steps:
      - {id: s1, kind: <step kind>, name: <label>, config: {...}, next: [s2]}

- Step ids are `s1`, `s2`, ... unique. `next` is a list of step ids; omit it on a last step. A trigger links implicitly to the first step in the list.
- An `if` step uses `next: {true: [s3], false: [s4]}`.
- **Every step must be reachable** from the first step; no cycles; **at most 15 steps**.
- Use `"{{fill_in}}"` (quoted) for any value you do not know: phone numbers, email addresses, IDs, sheet names. **Never put real credentials, API keys or tokens** in a spec.
- **Prefer a `wait_approval` step before anything customer-facing that the AI wrote** (emails, texts, quotes).

### Kinds and required config keys
Trigger kinds (the `trigger.kind`):
- `webhook`: `path`
- `schedule`: `cron`
- `form`: `title`
- `email_in`: `mailbox`
- `sms_in`: `number`

Step kinds (each step's `kind`):
- `http`: `method`, `url`
- `if`: `condition`
- `set`: `fields`
- `ai`: `prompt`
- `email_send`: `to`, `subject`, `body`
- `sheets_append`: `sheet`
- `sms_send`: `from`, `to`, `body`
- `slack_post`: `channel`, `text`
- `wait_approval`: `via`
- `crm_upsert`: `email`

All listed config keys are required; extra keys are allowed. A trigger kind cannot be used as a step and vice versa.

## Output file format
The example shows one automation; a real file has one per designed solution (ids `A1`, `A2`, ...).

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
            - {id: s1, kind: ai, name: Triage the lead, config: {prompt: "Classify the lead as emergency or routine and draft a short reply."}, next: [s2]}
            - {id: s2, kind: if, name: "Emergency?", config: {condition: "{{ $json.urgent }}"}, next: {true: [s3], false: [s4]}}
            - {id: s3, kind: sms_send, name: Text the on-call plumber, config: {from: "{{fill_in}}", to: "{{fill_in}}", body: "Emergency lead, call back now"}}
            - {id: s4, kind: slack_post, name: Queue for the office, config: {channel: "#leads", text: "New routine lead with a drafted reply"}}
    ---
    # Design

    One short paragraph per automation: what it does and why it solves its problems.

(The block above is indented only for display. Write the file starting at column 0 with `---`.)
