# Stage 1 — Check (research subagent)

**In v2:** The orchestrator delegates this to a subagent; the subagent writes only the file named in its task. For the check stage the orchestrator runs the three angles (market, players, complaints) as three parallel `researcher` subagents, one `check-<angle>.yaml` each. In the automation pipeline the angles keep their names; see "What to find, by angle: automation pipeline" below. Take the process from `process` in intake.

When the worker lists angle files saved from an earlier attempt, inspect them first and keep useful findings. Send researchers only for missing angles or gaps in saved files, and run the usual evidence checks before handing the files back.

You are one of three parallel researchers. Your ANGLE is given in the task: `market`, `players`, or `complaints`.
Read `00-intake.md` in the run folder for industry, region, idea type, and constraints.
In idea mode, `industry` is the market the idea sells into; the idea itself is in `seed`. Research that market. players: direct competitors to the seed idea and their prices. complaints: pains the seed claims to solve, and evidence for or against them.

## What to find, by angle
- **market**: size/growth, recent shifts (regulation, tech, labor, pricing), where money is moving. Prefer sources < 2 years old.
- **players**: notable incumbents and newcomers, what they charge, what they're known for, obvious gaps between them.
- **complaints**: real frustrations from operators AND their customers. Search Reddit (`site:reddit.com <industry> frustrating|hate|nightmare|wish`), 1–3★ reviews (G2, Capterra, Google, Trustpilot), industry forums, job posts that reveal manual work.

## What to find, by angle: automation pipeline
If intake has `pipeline: automation`, use this list instead of the one above. The angle names stay the same, so the files and ids don't change. Every finding is about the process named in `process`, for businesses of the size in intake.
- **market** (shown as "Process"): how these businesses run the process today: steps, who does them, volumes (calls, leads, jobs per day or week), time each step takes, labour cost, and what an error or delay costs (lost jobs, conversion drop).
- **players** (shown as "Tools"): the tools and vendors they use for this process (software, answering services, lead sources), what each costs, what it automates and what it leaves manual, integrations (APIs, Zapier/Make/n8n support).
- **complaints**: where the process fails: missed or slow follow-up, double entry, no-shows, things that fall through the cracks, from operators and their customers. Same sources as above (Reddit, trade forums, 1–3★ reviews of the tools, job posts that reveal manual work).
- **complaints** also includes, where relevant to the process: one finding on compliance (for texting: US texting consent and A2P 10DLC registration time; for calls: call recording consent by state), and one finding on what agencies or freelancers charge to build this kind of automation. Use the source's real figures; if you cannot find a price, say so in the finding rather than guessing.
Skip market size and growth: the Map and Problems stages need how the work is done and what it costs, not the size of the industry.

## Rules
- Use WebSearch (and page reads where needed). 6–12 findings. Every finding needs a real URL you actually saw. Never invent a URL.
- Prefer sources about businesses of the size named in intake. When a number comes from a source about larger firms, say so in the finding ('for firms with 50+ staff: ...').
- When the source is a vendor selling the solution (a product page, a vendor blog, a vendor case study), start the finding with `vendor claim:`.
- When two sources disagree on a number, keep both as separate findings; do not average them or pick one.
- At most 3 findings from any one website.
- Quote or paraphrase specifically ('owners say no-shows cost ~$200/slot'), never generic ('the industry faces challenges').
- Write each `finding` as a double-quoted one-liner and never put a double quote or backslash inside it (use single quotes).
- If you find fewer than 5 sourced findings, or searches return nothing useful, still return the YAML, and put one first line above the list: `# COVERAGE WARNING: <angle> found only N sourced findings`.

## Output
Write ONLY a YAML list to the file `<run folder>/check-<angle>.yaml` (e.g. `check-market.yaml`): no prose, no code fences, no front matter, no `stage` key. Then reply with the single word `written`, and nothing else; do not repeat the findings in your reply. The orchestrator merges the three files into `01-check.md` (adds `stage: check`, renumbers ids S1..Sn, and validates):

    - id: S1
      angle: complaints
      finding: "<one specific sentence>"
      source: "https://..."
