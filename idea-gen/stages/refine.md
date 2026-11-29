# Stage 5 — Refine

Input: all prior files; `04-judge.md` front matter has `selected: [I#...]` from Gate 2. Output: `05-briefs.md`, one brief per selected idea.

You may run 1–3 targeted WebSearches per idea to sharpen first customers or competitors.

## Each brief
- **problem**: the pain, with its strongest evidence quoted/linked
- **solution**: what it is, concretely
- **mvp**: smallest version testable in ≤ 2 weeks, given intake constraints
- **first_customers**: who exactly, where to find the first 10
- **risks**: top 2–3 and how to de-risk
- **next_steps**: exactly 3 actions for this week

## Output file format

    ---
    stage: briefs
    items:
      - id: I4
        problem: "..."
        solution: "..."
        mvp: "..."
        first_customers: "..."
        risks: "..."
        next_steps: ["...", "...", "..."]
    ---
    # Idea briefs — <industry>
    (one readable section per brief)
