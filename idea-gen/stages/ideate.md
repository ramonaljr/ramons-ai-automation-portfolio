# Stage 3 — Ideate

**In v2:** The orchestrator delegates this to a subagent (a `thinker`); the subagent writes only the file named in its task.

Input: `00-intake.md`, `02-diagnose.md` (only pain points listed in its `selected` field). Output: `03-ideas.md`.

Generate **15–25 ideas (10–15 in `mode: idea`, see below)**. Go wide first: obvious, adjacent, and weird. Don't self-censor — Judge filters later.

## Shape by idea_type
- **startup**: a product or company. Say who pays, and the core mechanism.
- **automation**: a sellable AI/automation workflow for businesses in this industry. Name trigger → steps → outcome, and the tools (n8n, Claude, CRM, phone/SMS, etc.).
- **content**: a content asset or campaign aimed at this industry (lead magnet, series, tool, newsletter). Name the format and the hook.

If intake has `mode: idea`: I1 is Ramon's seed idea, written up properly, with `seed: true`. Every idea, I1 included, must solve at least one selected P#: set I1's `solves:` to the selected P# it best addresses. Every other idea is a variant of it (a different buyer, a narrower wedge, a different channel or pricing), still solving selected P#. Generate 10–15 ideas in total instead of 15–25.

## Rules
- Write a short `buyer` for each idea naming the person or team who decides to pay.
- Every idea has `solves:` with 1+ selected `P#`. Ideas that solve nothing selected are not allowed (the validator rejects them).
- At least one idea per selected pain point.
- The pitch must name the concrete pain (use the P# wording) so Judge can trace demand to evidence. No generic 'AI platform for X' ideas.
- Respect constraints from intake (budget/skills/time) — but include 2–3 "stretch" ideas flagged `stretch: true`.
- Ids are I1, I2, … with no gaps or duplicates. Write `title` and `pitch` as double-quoted one-liners with no double quotes or backslashes inside.

## Output file format

    ---
    stage: ideas
    items:
      - id: I1
        title: "<short name>"
        buyer: "<who pays>"
        solves: ["P2"]
        pitch: "<2 sentences: what it is + why it works for that pain>"
        stretch: false
    ---
    # Ideas — <industry>

(The block above is indented only for display. Write the file starting at column 0 with `---`.)
