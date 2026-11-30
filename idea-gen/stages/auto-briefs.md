# Outcome stage 6: Briefs (what to promise, measure, build and, if asked, charge)

Input: all prior files. `05-impact.md` front matter has `selected: [A#...]` from the "Your build" stop. Output: `06-briefs.md` with `stage: briefs`, one brief per selected automation.

**Subagents:** one `thinker` per selected automation, in parallel, each writing its brief draft to `<run folder>/brief-<A#>.md`; the orchestrator merges them into `06-briefs.md`. Optionally a `researcher` to re-check what agencies or freelancers charge for this kind of build (cite the URL it fetched). One brief per selected id, no extras. The subagent writes only the file named in its task. Refer to the client by the intake `business` name.

## Fields and rules (per brief)
- `id`: the selected automation id (`A#`).
- `promise`: one or two plain sentences: what the client gets, in terms of the outcome (never a tool list).
- `kpis`: non-empty list, one entry per KPI the automation moves (`moves` in `04-design.md`; a KPI it does not move is rejected). Each entry: `kpi` (copied character for character from intake `outcome.kpis`), `baseline` and `target` (strings that contain a number, from `baseline` and `targets` in `02-map.md`), `measure` (how and from what record it is counted, in plain words), and `check_at` with **exactly** `week1`, `week4`, `week12`, each a non-empty string saying what you expect to see then.
- `risks`: list of at least 1 risk, each with how to de-risk it (consent for texting, AI mislabels, API limits). Mention a human approval step where AI writes to customers.
- `build_outline`: list of at least 3 concrete build steps in order (trigger, steps, tests, rollout), in terms of the `spec` in `04-design.md`.
- `client_inputs`: list of what the client must provide. **It must mention every `{{fill_in:label}}` label in that automation's `spec`** (the label text, any capitalisation). Empty list only when the spec has no labelled fill-ins.
- `pilot`: one or two sentences: a small, time-boxed first run and what it is compared with.
- `pricing` (optional): leave it out unless the owner wants a price and this automation has an available `usd_month` estimate. When present: `setup_usd` and `monthly_usd` each `{low, high}` (numbers of 0 or more, `low` <= `high`); `outcome_fee` (optional) either `{per: <what is counted>, usd: <number>}` or `{share_pct: <number above 0, up to 100>}`; `math`: the arithmetic as text with numbers; `assumptions`: non-empty list of strings. **`monthly_usd.high` must not exceed that automation's `usd_month.high` in `05-impact.md`** (the client never pays more than the gain). Base the setup on `effort_hours` and say what rate you used.
- All values are plain strings or numbers as above; quote any string containing a colon followed by a space.
- Plain language, no jargon. Never state a result as guaranteed.

## Output
Write `06-briefs.md` starting at column 0 with `---`. After the front matter add `# Briefs` and one readable paragraph per brief. The example is trimmed (one brief, with pricing) and indented only for display.

    ---
    stage: briefs
    items:
      - id: A1
        promise: Every call that rings out while the owner is on a job gets a text back within a minute, so fewer leads go to the next company.
        kpis:
          - kpi: answered leads %
            baseline: 67-70%
            target: 85-92%
            measure: Leads answered or texted within 5 minutes, divided by all leads, counted weekly from the phone log and the web form inbox
            check_at:
              week1: Every missed call in the week got a text, and the owner saw each alert
              week4: Answered leads at 78% or more
              week12: Answered leads at 85-92%
        risks:
          - The texting number is not registered for business texts, so messages are blocked; register it before launch
          - A text goes to someone who asked not to be contacted; keep a stop list and honour replies of STOP
        build_outline:
          - Get a business number and register it for business texts
          - Build the missed-call webhook that fires the text-back and the owner alert
          - Test with 10 real missed calls, then switch it on for weekday hours first
        client_inputs:
          - The business number that customers call
          - The owner phone number for alerts
        pilot: Two weeks on weekdays, comparing answered leads to the previous two weeks, then turn on evenings and weekends.
        pricing:
          setup_usd: {low: 1200, high: 2000}
          monthly_usd: {low: 150, high: 300}
          outcome_fee: {per: extra job booked from a recovered lead, usd: 40}
          math: "Setup: 8 to 14 build hours x $150 an hour = $1,200 to $2,100, rounded to $1,200-$2,000. Monthly: about 5% of the $3,440 low-case value = $170, with run cost $20-$30 included"
          assumptions:
            - The owner agrees to count a recovered lead as a lead that was texted and later booked
            - Twilio costs are paid by the client directly
    ---
    # Briefs

    A1 gets a missed call answered by text within a minute and tells the owner.