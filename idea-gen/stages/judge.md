# Stage 4 — Judge

**In v2:** The orchestrator delegates this to a subagent; the subagent writes only the file named in its task. It must be a fresh `thinker` that did not write the ideas.

You did NOT write these ideas. Be a skeptical investor/operator. Input: `judge-intake.yaml` (if present, else `00-intake.md`), `01-check.md`, `02-diagnose.md`, and **`judge-input.yaml`** (the ideas, blinded: no `seed` or `stretch` flags, pitches trimmed to 1-2 lines, order shuffled; written by `scripts/blind_ideas.py`). Do not read `03-ideas.md`. Output: `04-judge.md`.

## Criteria (score each 1–5, integers only)
| key | meaning | 5 means |
|---|---|---|
| demand | evidence people want this, from the cited pain points' evidence | strong, repeated, sourced demand |
| competition | how open the gap is | few/weak alternatives |
| effort | how easy to build/launch for THIS user's constraints | very LOW effort (easiest) |
| money | startup: market size · automation: value per client · content: lead/reach potential | large |
| fit | match with intake constraints and skills | perfect fit |

**Effort scale: 5 = very low effort (easiest to build), 1 = very heavy build.** Higher is always better, for every criterion. (The automation Impact stage uses the opposite scale for its own `effort` key.)

## Rules
- Score EVERY idea in `judge-input.yaml` exactly once, using its exact id. Do not add, skip or rename ids (the validator rejects unscored or unknown ids).
- For each criterion write the **reason first**, then the score. Reasons must point at evidence (`P#`, `S#`) where possible.
- Write one `validation_question` for each idea. In plain English, ask what the owner most needs to find out from customers, a small trial, or a pricing test.
- Write each reason as a double-quoted one-liner; never use a double quote or backslash inside it (use single quotes).
- Do not pad or spread scores artificially; equal scores are fine when the ideas are equal.
- Judge each idea on its pitch and the evidence alone.
- Give each idea a `recommendation`: `build` (strong evidence & fit), `narrow` (viable if narrowed/pivoted), or `skip` (structural blocker or weak evidence).
- Do NOT compute totals or rank — `score.py` does that.
- Do NOT add a `selected` field; the orchestrator adds it after ranking.

## Output file format

    ---
    stage: judge
    items:
      - id: I1
        recommendation: build   # build | narrow | skip
        reasons:
          demand: "<why, citing P#/S#>"
          competition: "<why>"
          effort: "<why>"
          money: "<why>"
          fit: "<why>"
        # every score: 1 = worst, 5 = best; effort 5 = very low effort (easiest), 1 = very heavy build
        scores: {demand: 4, competition: 3, effort: 5, money: 3, fit: 4}
        validation_question: "Will independent operators pay monthly to prevent these missed bookings?"
    ---
    # Judgement — <industry>
    (one paragraph per idea; ranking table is appended by score.py)

(The block above is indented only for display. Write the file starting at column 0 with `---`.)
