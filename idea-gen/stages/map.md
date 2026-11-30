# Automation stage 2 — Map

Input: `00-intake.md` (industry, process, tools, region, constraints), `01-check.md`. Output: `02-map.md`.

**Subagents:** one `thinker` writes `02-map.md` from the intake and the check findings. Optionally a `researcher` first fills gaps on how the process runs (write to `<run folder>/map-notes.md`). The orchestrator checks the result and fixes it. The subagent writes only the file named in its task.

Map how the named process runs TODAY, from the first trigger to the last step, as swimlanes (who does what).

## Fields and rules
- `lanes`: non-empty list of the real people at a business of this size (for example Customer, Owner/Tech, Helper), not departments. A 1-5 person shop has no "Dispatch" or "Accounting" team; name who actually does the work. Typically 2-4.
- `steps`: 2 to 12 steps allowed by the validator, but **use at most 9**; the diagrams get crowded. Merge trivial steps.
  - **Include the trigger's failure path as its own step when the research shows it happens** (the call that goes unanswered, the voicemail nobody returns, the web form left half filled). Mark it `pain: true` if it loses customers.
  - `id`: `M1`, `M2`, ... unique.
  - `lane`: one of `lanes`, exactly as written.
  - `label`: what happens today, at most 40 characters. Describe the current process only; no solution words (no "AI", "automated", "auto-reply", "bot", "workflow").
  - `tool`: what is used today (string, may be empty if nothing).
  - `minutes`: typical **hands-on** minutes per run (number, 0 or more): time a person actually works, not time spent waiting.
  - `wait_minutes` (optional): elapsed delay before or after this step when nobody is working on it (a lead waiting 120 minutes for a callback, a quote sitting two days). Omit it when there is no meaningful wait.
  - `pain`: `true` if this step is where time, money or customers are lost, else `false`.
- `edges`: list of `[from, to]` pairs of existing step ids, in flow order.
- Ground the map in the intake tools and `01-check.md`; do not invent tools the business does not use.
- Mark 2 to 5 steps as `pain: true`. Do NOT propose solutions here.
- Write `label` and `tool` as short values; quote any value containing a colon.

## Output file format

    ---
    stage: map
    lanes: [Customer, Owner]
    steps:
      - {id: M1, lane: Customer, label: Calls or fills in web form, tool: Phone / website, minutes: 5, pain: false}
      - {id: M2, lane: Owner, label: Call goes to voicemail, tool: Phone, minutes: 0, wait_minutes: 180, pain: true}
      - {id: M3, lane: Owner, label: Log lead and call back, tool: Notebook + Google Sheets, minutes: 15, pain: true}
      - {id: M4, lane: Owner, label: Site visit and measure, tool: Phone camera, minutes: 60, pain: false}
      - {id: M5, lane: Owner, label: Write quote by hand, tool: Word template, minutes: 45, wait_minutes: 2880, pain: true}
      - {id: M6, lane: Owner, label: Chase the quote by phone, tool: Phone + email, minutes: 20, pain: true}
    edges: [[M1, M2], [M2, M3], [M3, M4], [M4, M5], [M5, M6]]
    ---
    # Current process

    A short paragraph walking through the flow and naming the pain steps.

(The block above is indented only for display. Write the file starting at column 0 with `---`.)
