# Stage 5 — Refine

**In v2:** The orchestrator delegates this to a subagent (a `researcher` per idea for the price re-checks, a `thinker` for the briefs); the subagent writes only the file named in its task.

Input: all prior files; `04-judge.md` front matter has `selected: [I#...]` from Gate 2. Output: `05-briefs.md`, one brief per selected idea.

For EACH idea, run 1–3 WebSearches before writing its brief. At least one must re-check the prices of the closest competitors or the tools the MVP depends on, since those go stale fastest. Cite what you find with its URL in the brief (e.g. in `risks` or `mvp`). If a search finds nothing newer, say so in one clause and keep the `01-check.md` figure with its S# id. Never invent a URL or a price.

## Each brief
- **problem**: the pain, with its strongest evidence quoted/linked
- **solution**: what it is, concretely
- **mvp**: smallest version testable in ≤ 2 weeks, given intake constraints
- **first_customers**: who exactly, where to find the first 10
- **risks**: top 2–3 and how to de-risk
- **economics**: mapping with `pricing_model` (concrete price range + billing cadence), `target_wtp_evidence` (`S#` or `assumption: ...`), `estimated_build_cost` (hours/dollars), and `path_to_first_10k_mrr` (customers × price)
- **next_steps**: exactly 3 actions for this week

All fields are single strings except `next_steps` (a list of exactly 3 strings) and `economics` (a mapping of 4 non-empty strings). For anything multi-line (problem, risks, first_customers) use a YAML block scalar (`key: |`) and put quotes and links inside it. Brief `id` = the selected idea's id (I#): one brief per selected id, no extras.

## Output file format

    ---
    stage: briefs
    items:
      - id: I4
        problem: |
          <pain, with the strongest evidence quoted and linked>
        solution: "<what it is>"
        mvp: "<2-week version>"
        first_customers: |
          <who exactly; where to find the first 10>
        risks: |
          1. <risk> — <how to de-risk>
          2. <risk> — <how to de-risk>
        economics:
          pricing_model: "$99–$199/mo per seat"
          target_wtp_evidence: "S4"
          estimated_build_cost: "20–30 hours solo ($0–$50/mo infra)"
          path_to_first_10k_mrr: "67 clinics at $150/mo"
        next_steps: ["<action 1>", "<action 2>", "<action 3>"]
    ---
    # Idea briefs — <industry>
    (one readable section per brief)

(The block above is indented only for display. Write the file starting at column 0 with `---`.)
