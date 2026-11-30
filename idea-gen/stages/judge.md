# Stage 4 — Judge

**In v2:** The orchestrator delegates this to a subagent; the subagent writes only the file named in its task. It must be a fresh `thinker` that did not write the ideas.

You did NOT write these ideas. Be a skeptical investor/operator. Input: `00-intake.md`, `01-check.md`, `02-diagnose.md`, `03-ideas.md`. Output: `04-judge.md`.

## Criteria (score each 1–5, integers only)
| key | meaning | 5 means |
|---|---|---|
| demand | evidence people want this, from the cited pain points' evidence | strong, repeated, sourced demand |
| competition | how open the gap is | few/weak alternatives |
| effort | how easy to build/launch for THIS user's constraints | very LOW effort |
| money | startup: market size · automation: value per client · content: lead/reach potential | large |
| fit | match with intake constraints and skills | perfect fit |

## Rules
- Score EVERY idea in `03-ideas.md` exactly once, using its exact id. Do not add, skip or rename ids (the validator rejects unscored or unknown ids).
- For each criterion write the **reason first**, then the score. Reasons must point at evidence (`P#`, `S#`) where possible.
- Write each reason as a double-quoted one-liner; never use a double quote or backslash inside it (use single quotes).
- Use the full range. If more than half your scores for a criterion are the same number, reconsider.
- Score the seed idea (`seed: true`) exactly like the others; don't favour it.
- Do NOT compute totals or rank — `score.py` does that.
- Do NOT add a `selected` field; the orchestrator adds it after ranking.

## Output file format

    ---
    stage: judge
    items:
      - id: I1
        reasons:
          demand: "<why, citing P#/S#>"
          competition: "<why>"
          effort: "<why>"
          money: "<why>"
          fit: "<why>"
        scores: {demand: 4, competition: 3, effort: 5, money: 3, fit: 4}
    ---
    # Judgement — <industry>
    (one paragraph per idea; ranking table is appended by score.py)

(The block above is indented only for display. Write the file starting at column 0 with `---`.)
