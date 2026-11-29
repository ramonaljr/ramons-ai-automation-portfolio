# Stage 1 — Check (research subagent)

You are one of three parallel researchers. Your ANGLE is given in the task: `market`, `players`, or `complaints`.
Read `00-intake.md` in the run folder for industry, region, idea type, and constraints.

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
Return ONLY a YAML list: no prose, no code fences, no front matter, no `stage` key. The orchestrator merges the three lists into `01-check.md` (adds `stage: check`, renumbers ids S1..Sn, and validates):

    - id: S1
      angle: complaints
      finding: "<one specific sentence>"
      source: "https://..."
