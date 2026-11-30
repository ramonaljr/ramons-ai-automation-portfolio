# Automation stage 4 — Design

Input: `00-intake.md`, `02-map.md`, `03-problems.md` (only problems in its `selected` field). Output: `04-design.md`.

**Subagents:** one `thinker` per selected problem group (run in parallel when the problems are independent), each writing a draft of its automation to `<run folder>/design-<n>.md`; the orchestrator merges them into `04-design.md` (ids `A1`, `A2`, ... without gaps). Or a single `thinker` if there are 1 to 2 problems. The orchestrator checks each spec against the rules below; use a `checker` for format fixes. The subagent writes only the file named in its task.

Design **one automation per problem or tightly related group**, each solving only problems selected at Gate 1.

## Fields per automation
- `id`: `A1`, `A2`, ... unique.
- `solves`: non-empty list of selected `P#` ids.
- `future_steps`: 2 to 12 steps of the process AFTER automation, in the map format plus `automated: true|false`: `id` (`M1`...), `lane` (a lane that exists in `02-map.md`), `label` (at most 40 characters), `tool`, `minutes`, `pain`, `automated`. Steps no longer needing a person have `minutes: 0` or small.
- `human_steps`: list of strings, what a person still does (may be empty).
- `tools`: non-empty list of strings, the tools involved, each with its monthly cost in brackets, e.g. `Claude API (about $10/month)` or `Gmail (already in intake)`.
- **Tool rule:** use only tools named in intake or in the check findings. If intake has no tools, add at most 2 new paid tools, and name their monthly cost in `tools`. Respect the budget in `constraints`.
- Every `P#` selected at Gate 1 must appear in the `solves` of at least one automation; if one automation cannot cover a problem, design another.
- `spec`: the workflow spec (below).

## The workflow spec
`spec` is a platform-neutral workflow that is later exported to n8n, Make and Zapier.

    name: <short title>
    trigger: {kind: <trigger kind>, name: <label>, config: {...}}
    steps:
      - {id: s1, kind: <step kind>, name: <label>, config: {...}, next: [s2]}

- Step ids are `s1`, `s2`, ... unique. `next` is a list of step ids; omit it on a last step. A trigger links implicitly to the first step in the list.
- An `if` step uses `next: {true: [s3], false: [s4]}`. **Both branches must be non-empty lists** (an empty branch is rejected). If a branch should do nothing, point it at a `set` step named "No action".
- **Every step must be reachable** from the first step; no cycles; **at most 15 steps**.
- Use `"{{fill_in}}"` (quoted) for any value you do not know: phone numbers, email addresses, IDs, sheet names, URLs. Add a short label when it helps the builder: `"{{fill_in:on-call phone}}"`. **Never put real credentials, API keys or tokens** in a spec. **Never use placeholder hosts**: a URL or address containing `example.com`, `example.org` or `localhost` is rejected; use `"{{fill_in:<what it is>}}"` instead.
- **An `ai` step replies with text, so `{{ $json.urgent }}` after it points at nothing.** If any later step uses a field of the AI's answer, list the field names in the ai step's `config.json_keys` (for example `json_keys: [urgent, reply]`). The converters ask the model for a JSON object with those keys and split it into fields. Validator rule: every `$json.<key>` used in a step reachable after an `ai` step must be in that ai step's `json_keys`, otherwise it is an error. Data from before the ai step (for example the customer's email on the trigger) is no longer in `$json` after it: reference it by the trigger's name, `{{ $('<trigger name>').item.json.Email }}`, or add it to `json_keys` and tell the prompt to copy it.
- **Approval rule (validator error, not a preference):** any path from an `ai` step to a customer-facing `sms_send` or `email_send` must pass through a `wait_approval` step. A step is customer-facing when it has `config.customer_facing: true`, or when it is an `sms_send`/`email_send` whose `to` is a data expression (`{{ ... }}`) and not a `{{fill_in}}` placeholder or a fixed staff address. Set `customer_facing: false` on a step that only goes to staff but uses an expression. Messages to staff (a Slack post, a text to the owner) need no approval.
- Optional: a `form` trigger takes `config.fields`, a list of field names (default Name, Phone, Address, Issue, Urgency). An `http` step takes optional `body`, `headers` and `auth` (`bearer`, `basic` or `header`).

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
          - {id: M1, lane: Customer, label: Sends a question through the web form, tool: Website form, minutes: 3, pain: false, automated: false}
          - {id: M2, lane: Office, label: AI drafts a reply, flags hard ones, tool: Claude, minutes: 0, pain: false, automated: true}
          - {id: M3, lane: Office, label: Owner approves the drafted reply, tool: Slack, minutes: 2, pain: false, automated: false}
          - {id: M4, lane: Office, label: Approved reply is emailed, tool: Gmail, minutes: 0, pain: false, automated: true}
        human_steps:
          - Owner approves every reply before the customer sees it
          - Owner answers questions about prices or refunds personally
        tools: [Claude API (about $10/month), Gmail (already in intake), Slack (already in intake)]
        spec:
          name: Drafted replies to web enquiries
          trigger: {kind: form, name: Enquiry form, config: {title: Ask us a question, fields: [Name, Email, Question]}}
          steps:
            - {id: s1, kind: ai, name: Draft the reply, config: {prompt: "Read the customer's question and write a short, friendly reply. Set needs_staff to true for questions about prices, refunds or complaints.", json_keys: [needs_staff, reply]}, next: [s2]}
            - {id: s2, kind: if, name: "Needs a person?", config: {condition: "{{ $json.needs_staff }}"}, next: {true: [s3], false: [s4]}}
            - {id: s3, kind: slack_post, name: Tell the owner, config: {channel: "#enquiries", text: "This question needs you. Draft: {{ $json.reply }}"}}
            - {id: s4, kind: wait_approval, name: Owner approves the reply, config: {via: slack}, next: [s5]}
            - {id: s5, kind: email_send, name: Email the reply, config: {to: "{{ $('Enquiry form').item.json.Email }}", subject: "Re: your question", body: "{{ $json.reply }}"}}
    ---
    # Design

    One short paragraph per automation: what it does and why it solves its problems.

(The block above is indented only for display. Write the file starting at column 0 with `---`.)
