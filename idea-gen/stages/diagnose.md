# Stage 2 — Diagnose

**In v2:** The orchestrator delegates this to a subagent (a `thinker`); the subagent writes only the file named in its task.

Input: `00-intake.md`, `01-check.md`. Output: write `02-diagnose.md`.

Turn the research into **8–15 distinct pain points**. A pain point is a specific, recurring problem someone would pay or change behaviour to fix.

## Rules
- Cluster findings; each pain point cites 1+ `S#` ids from `01-check.md` in `evidence`. Only use S# ids that exist there; never invent ids. No evidence → don't include it.
- `severity` 1–5 (integer): 5 = costs real money/time daily and people complain loudly; 1 = mild annoyance.
- Write each `pain` as a double-quoted one-liner with no double quotes or backslashes inside it.
- Note who feels it (owner, staff, end customer) in the body.
- Do NOT propose solutions here.
- Do NOT write a `selected` field; the orchestrator adds it at Gate 1.

## Output file format

    ---
    stage: diagnose
    industry: "<from intake>"
    idea_type: <from intake>
    items:
      - id: P1
        pain: "<specific problem>"
        evidence: ["S3", "S7"]
        severity: 4
    ---
    # Pain points — <industry>
    (A short table: id | pain | who feels it | severity | evidence)

(The block above is indented only for display. Write the file starting at column 0 with `---`.)
