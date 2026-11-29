# Stage 4 — Judge

You did NOT write these ideas. Be a skeptical investor/operator. Input: `00-intake.md`, `02-diagnose.md`, `03-ideas.md`. Output: `04-judge.md`.

## Criteria (score each 1–5, integers only)
| key | meaning | 5 means |
|---|---|---|
| demand | evidence people want this, from the cited pain points' evidence | strong, repeated, sourced demand |
| competition | how open the gap is | few/weak alternatives |
| effort | how easy to build/launch for THIS user's constraints | very LOW effort |
| money | startup: market size · automation: value per client · content: lead/reach potential | large |
| fit | match with intake constraints and skills | perfect fit |

## Rules
- For each criterion write the **reason first**, then the score. Reasons must point at evidence (`P#`, `S#`) where possible.
- Use the full range. If more than half your scores for a criterion are the same number, reconsider.
- Do NOT compute totals or rank — `score.py` does that.

## Output file format

    ---
    stage: judge
    items:
      - id: I1
        reasons: {demand: "...", competition: "...", effort: "...", money: "...", fit: "..."}
        scores:  {demand: 4, competition: 3, effort: 5, money: 3, fit: 4}
    ---
    # Judgement — <industry>
    (one paragraph per idea; ranking table is appended by score.py)
