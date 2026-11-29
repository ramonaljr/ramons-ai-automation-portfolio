# Stage 2 — Diagnose

Input: `00-intake.md`, `01-check.md`. Output: write `02-diagnose.md`.

Turn the research into **8–15 distinct pain points**. A pain point is a specific, recurring problem someone would pay or change behaviour to fix.

## Rules
- Cluster findings; each pain point cites 1+ `S#` ids or URLs from `01-check.md` in `evidence`. No evidence → don't include it.
- `severity` 1–5: 5 = costs real money/time daily and people complain loudly; 1 = mild annoyance.
- Note who feels it (owner, staff, end customer) in the body.
- Do NOT propose solutions here.

## Output file format

    ---
    stage: diagnose
    industry: <from intake>
    idea_type: <from intake>
    items:
      - id: P1
        pain: "<specific problem>"
        evidence: ["S3", "S7"]
        severity: 4
    ---
    # Pain points — <industry>
    (A short table: id | pain | who feels it | severity | evidence)
