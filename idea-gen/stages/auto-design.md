# Outcome stage 4: Design (fix the leaks behind the targets)

Input: `00-intake.md` (business, size, tools, budget, `outcome.kpis`), `01-research.md` (findings S1..Sn), `02-map.md` (lanes, steps, baseline, `leaks` L#, economics and the agreed `targets`). Output: `04-design.md` with `stage: design`.

**Subagents:** one `thinker` per group of related leaks (run in parallel when the leaks are independent), each writing a draft of its automation to `<run folder>/design-<n>.md`; the orchestrator merges them into `04-design.md` (ids `A1`, `A2`, ... without gaps). Or a single `thinker` when there are 1 to 2 leaks. The worker validates `04-design.md` after your turn, so check each spec against the rules below yourself (use a `checker` for format fixes). The subagent writes only the file named in its task.

Design **one automation per leak or tightly related group of leaks**. The aim is to move the KPIs to the `targets` in `02-map.md`, not to automate for its own sake.

## Which leaks to fix
`02-map.md` `targets` lists the KPIs the owner agreed to move. Each leak in the map may carry a `kpi`. **Every leak whose `kpi` has a `targets` entry must appear in the `fixes` of at least one automation** (the validator rejects the design otherwise). Leaks with no `kpi`, or a KPI that has no target, are optional: fix them when it is cheap (for example the same automation already touches that step). Do not invent leaks; use only the ids in `02-map.md`.

## Fields per automation
- `id`: `A1`, `A2`, ... unique.
- `fixes`: non-empty list of existing `L#` leak ids from `02-map.md`.
- `moves`: non-empty list of `{kpi, delta: {low, high, unit}, basis}`: how much this automation should move an intake KPI. `kpi` is copied character for character from intake `outcome.kpis`; `delta` is the expected change in the KPI's own unit, with `unit` copied from that KPI's `baseline` in `02-map.md` (a pct KPI moves in `pct` points; the validator rejects a different unit), `low` <= `high`. For `direction: decrease`, use negative changes (e.g. -25 to -20 minutes); for `direction: increase` or a legacy baseline without direction, use positive changes. Zero is allowed at either end; `basis` cites S# findings from `01-research.md` or starts with `assumption:` or `intake:` and shows the reasoning. Be conservative: the deltas of all automations together should land near the targets, in the correct direction.
- `future_steps`: 2 to 12 steps of the process AFTER automation, in the map format plus `automated: true|false`: `id` (`M1`...), `lane` (a lane that exists in `02-map.md`), `label` (at most 40 characters), `tool`, `minutes`, `pain`, `automated`. Steps no longer needing a person have `minutes: 0` or small.
- `spec_steps` (on each `future_steps` item): **required on every step with `automated: true`**: a non-empty list of the spec step ids (`s1`, `s2`, ...) in this automation's `spec` that do that work. Each id must exist in the spec. Optional on steps a person does.
- When evidence establishes that this KPI change affects a distinct population or process slice, add `leaks` to that move (one or more IDs from its automation’s `fixes`) and `independence_basis` (an S# citation or `intake:` claim that identifies why the affected work does not overlap). Omit both when independence is unclear. Assume that two moves on the same leak can overlap.
- `human_steps`: list of strings, what a person still does (may be empty).
- `tools`: non-empty list of strings, the tools involved, each with its monthly cost in brackets, e.g. `Claude API (about $10/month)` or `Gmail (already in intake)`.
- `new_tools` (optional): tools this automation needs that are not in intake, `[{name, usd_month}]`, **at most 2 per automation**, `usd_month` a number of 0 or more. Each also appears in `tools` with its cost.
- **Tool rule:** use only tools named in intake or in the research findings, plus at most 2 new paid tools per automation, listed in `new_tools`. Respect the budget in intake `budget`: the sum of every automation's `new_tools` plus the running cost of paid tools it uses must fit.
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
The example shows one automation; a real file has one per designed solution (ids `A1`, `A2`, ...). It is the automation for the first leak of the example plumbing business.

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
    ---
    # Design

    One short paragraph per automation: which leak it fixes, what it does and which KPI it should move.

(The block above is indented only for display. Write the file starting at column 0 with `---`.)
