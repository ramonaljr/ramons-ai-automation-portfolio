# Stage 1 — Check (research subagent)

**In v2:** The orchestrator delegates this to a subagent; the subagent writes only the file named in its task. For the check stage the orchestrator runs the three angles (market, players, complaints) as three parallel `researcher` subagents, one `check-<angle>.yaml` each. In the automation pipeline the angles keep their names but mean: market = how these businesses run the named process today (volumes, labour cost); players = the tools and vendors they use; complaints = the failures and complaints in that process. Take the process from `process` in intake.

You are one of three parallel researchers. Your ANGLE is given in the task: `market`, `players`, or `complaints`.
Read `00-intake.md` in the run folder for industry, region, idea type, and constraints.
If intake has `mode: idea`, the `industry` field is Ramon's own idea (also in `seed`). Research the market it sells into. players: direct competitors to the seed idea and their prices. complaints: pains the seed claims to solve, and evidence for or against them.

## What to find, by angle
- **market**: size/growth, recent shifts (regulation, tech, labor, pricing), where money is moving. Prefer sources < 2 years old.
- **players**: notable incumbents and newcomers, what they charge, what they're known for, obvious gaps between them.
- **complaints**: real frustrations from operators AND their customers. Search Reddit (`site:reddit.com <industry> frustrating|hate|nightmare|wish`), 1–3★ reviews (G2, Capterra, Google, Trustpilot), industry forums, job posts that reveal manual work.

## Rules
- Use WebSearch (and page reads where needed). 6–12 findings. Every finding needs a real URL you actually saw. Never invent a URL.
- Quote or paraphrase specifically ('owners say no-shows cost ~$200/slot'), never generic ('the industry faces challenges').
- Write each `finding` as a double-quoted one-liner and never put a double quote or backslash inside it (use single quotes).
- If you find fewer than 5 sourced findings, or searches return nothing useful, still return the YAML, and put one first line above the list: `# COVERAGE WARNING: <angle> found only N sourced findings`.

## Output
Write ONLY a YAML list to the file `<run folder>/check-<angle>.yaml` (e.g. `check-market.yaml`): no prose, no code fences, no front matter, no `stage` key. Then reply with the single word `written`, and nothing else; do not repeat the findings in your reply. The orchestrator merges the three files into `01-check.md` (adds `stage: check`, renumbers ids S1..Sn, and validates):

    - id: S1
      angle: complaints
      finding: "<one specific sentence>"
      source: "https://..."
