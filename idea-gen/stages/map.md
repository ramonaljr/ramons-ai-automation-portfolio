# Automation stage 2 — Map

Input: `00-intake.md` (industry, process, tools, region, constraints), `01-check.md`. Output: `02-map.md`.

**Subagents:** one `thinker` writes `02-map.md` from the intake and the check findings. Optionally a `researcher` first fills gaps on how the process runs (write to `<run folder>/map-notes.md`). The orchestrator checks the result and fixes it. The subagent writes only the file named in its task.

Map how the named process runs TODAY, from the first trigger to the last step, as swimlanes (who does what).

## Fields and rules
- `lanes`: non-empty list of role names (customer, office, field staff, system...). Typically 2-4.
- `steps`: 2 to 12 steps; **keep it at 9 or fewer where possible**, the diagrams get crowded. Merge trivial steps.
  - `id`: `M1`, `M2`, ... unique.
  - `lane`: one of `lanes`, exactly as written.
  - `label`: what happens, at most 40 characters.
  - `tool`: what is used today (string, may be empty if nothing).
  - `minutes`: typical hands-on minutes per run (number, 0 or more).
  - `pain`: `true` if this step is where time, money or customers are lost, else `false`.
- `edges`: list of `[from, to]` pairs of existing step ids, in flow order.
- Ground the map in the intake tools and `01-check.md`; do not invent tools the business does not use.
- Mark 2 to 5 steps as `pain: true`. Do NOT propose solutions here.
- Write `label` and `tool` as short values; quote any value containing a colon.

## Output file format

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

    A short paragraph walking through the flow and naming the pain steps.

(The block above is indented only for display. Write the file starting at column 0 with `---`.)
