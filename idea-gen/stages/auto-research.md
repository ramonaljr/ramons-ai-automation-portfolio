# Outcome stage 1: Research (researcher subagent, quoted evidence)

**In the outcome flow:** the orchestrator runs four parallel `researcher` subagents, one per angle: `process`, `tools`, `failures`, `benchmarks`. Each writes one file, `research-<angle>.yaml`, and replies `written`. A `checker` then verifies the quotes, and the worker merges the files into `01-research.md` after the orchestrator's turn (see "After you write", below).

When the worker lists angle files saved from an earlier attempt, inspect them first and keep useful findings. Send researchers only for missing angles or gaps in saved files. Run the quote checks below for the final files.

You are one researcher. Your ANGLE is given in the task. Read `00-intake.md` in the run folder: `business`, `size`, `process` (start and end), `outcome` (statement and `kpis`), `volumes`, `avg_job_value`, `handled_by`, `tools`, `region`. Every finding is about the process in `process`, for businesses of the size in `size`.

## What to find, by angle
- **process**: how businesses of this size run the process today: the steps, who does them, volumes (calls, leads, jobs per day or week), minutes per step, labour cost, and what a delay or an error costs (lost jobs, conversion drop).
- **tools**: the tools and vendors used for this process (software, answering services, lead sources): prices, what each automates and what it leaves manual, integrations (Zapier, Make, n8n, API). Compliance belongs here: US texting consent, A2P 10DLC registration time, call-recording consent by state. Only the items relevant to the process.
- **failures**: where the process fails: missed or slow follow-up, double entry, no-shows, jobs that fall through the cracks. Hear it from operators AND their customers: Reddit (`site:reddit.com <trade> missed calls|no-shows|lost jobs`), trade forums, 1-3 star reviews of the business type and of the tools, job posts that reveal manual work.
- **benchmarks**: measured numbers for the KPIs in intake `outcome.kpis` (answer rates, speed-to-lead, conversion, no-show rates), and what agencies or freelancers charge to build this kind of automation (Upwork job posts, Fiverr gigs, agency pricing pages). Search for each KPI by name.

Skip market size and growth. The later stages need how the work is done, how it fails and what it costs, not how big the industry is.

## Rules
- Use WebSearch and open the pages. Aim for 4 to 6 distinct findings. Add more, up to 12, only to cover a material gap. Every finding needs a real https URL **you opened**. Never invent a URL and never cite a page you only saw in a search snippet.
- `quote` is copied **verbatim** from the page you opened: at most 25 words, same spelling and numbers, no ellipses stitched from two places. A checker will open every source and drop any finding whose quote is not on the page.
- `finding` is one specific sentence in your own words. **Every number in `finding` must also appear in `quote`** (so `$61,550` in the finding means `$61,550` in the quote). Do not compute, round or convert numbers in `finding`; if a number needs arithmetic, leave it out and let the Map stage do the maths.
- `kind` is one of: `vendor` (the page sells the solution or a rival tool), `forum` (Reddit, trade forums), `review` (customer or operator reviews), `gov` (government or regulator), `survey` (a survey or study by a non-vendor), `job_post` (job listings, freelance job posts), `secondary` (news, blog or report quoting someone else).
- `kind: vendor` is never the only basis for a number. When you cite a vendor number, also look for a non-vendor source for the same thing (forum, review, gov, survey) and include it; if you cannot find one, keep the vendor finding anyway and begin its `finding` with `vendor claim:`.
- When two sources disagree on a number, keep both as separate findings. Do not average them or pick one.
- `size` says which business size the number applies to ("3-truck shop", "firms with 50+ staff", "small businesses, all industries"). Say plainly when it is not the size in intake; do not stretch a number from big firms to small ones.
- At most 3 findings from any one website in your angle file (subdomains of one site count together). The validator counts per angle, so the four angles may each use the same site up to 3 times.
- Quote and paraphrase specifically ("owners say no-shows cost about $200 a slot"), never generically ("the industry faces challenges").
- `retrieved` (optional) is the date you opened the page, `YYYY-MM-DD`.
- Write every string as a double-quoted one-liner with no inner double quotes and no backslashes (use single quotes inside). Quote any value containing a colon.
- If you find fewer than 4 sourced findings, or searches return nothing useful, still write the file with what you have, and put one first line above the list: `# COVERAGE WARNING: <angle> found only N sourced findings`.

## Output
Write ONLY a YAML list to `<run folder>/research-<angle>.yaml` (for example `research-tools.yaml`): no prose, no code fences, no front matter, no `stage` key. Number your own ids `S1`, `S2`, ... within the file (the merge renumbers them across angles). Then reply with the single word `written`, and nothing else.

    - id: S1
      angle: tools
      finding: "Twilio says A2P 10DLC campaign review takes about 3 to 5 business days after submission"
      quote: "A2P 10DLC campaign registration review typically takes 3 to 5 business days after submission"
      source: "https://www.twilio.com/docs/messaging/compliance/a2p-10dlc"
      kind: vendor
      size: "any US business texting customers"
      retrieved: "2026-11-02"
    - id: S2
      angle: tools
      finding: "A small business owner reports paying about $400 a month for an answering service billed at $1.50 a minute"
      quote: "Tried an answering service at $1.50 a minute, ended up paying $400 a month"
      source: "https://www.reddit.com/r/smallbusiness/comments/1d3m7pw/answering_service_worth_it/"
      kind: forum
      size: "owner-run service business"

## After you write (orchestrator, not the researcher)
1. For each `research-<angle>.yaml`, run a Haiku-class `checker` subagent (the `checker` agent, which uses `${IDEA_LIGHT_MODEL}`). It opens each distinct `source` once per check and confirms every `quote` about that source is on the page, word for word. It deletes the findings that fail from the file (Edit) and reports `id`, `angle` and the reason for each: page not reachable, quote not on the page, number differs, page does not support the finding.
2. The orchestrator writes the dropped findings to `<run folder>/research-dropped.yaml`, a list of `{angle, id, source, reason}` (ids as they were in the angle file, before the merge). Write it even when nothing was dropped (`[]`).
3. If an angle is now under 4 findings, re-brief its researcher once with only the gap and verify the new quotes; if it is still under 4, make the first line of the angle file `# COVERAGE WARNING: <angle> found only N sourced findings` with N the real count (the validator checks N).
4. Stop there: the worker merges and validates after your turn; do not write 01-research.md by hand. It merges the four angle files into `01-research.md` (`stage: research`, `business` from intake, ids renumbered S1..Sn) and runs the validator.
