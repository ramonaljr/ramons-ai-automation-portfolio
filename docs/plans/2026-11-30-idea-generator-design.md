# Idea Generator — Design

**Date:** 2026-11-30
**Status:** Approved

## Purpose

An internal tool that takes an industry and runs it through a staged pipeline (research → diagnose → ideate → judge → refine) to produce a small set of well-evidenced, scored idea briefs.

## Decisions

| Topic | Decision |
|---|---|
| Idea types | User chooses at intake: startup/business, AI automation, content/marketing |
| Form factor | Internal Claude Code skill (`/idea-gen`) with one subagent per stage |
| Research | Live web research, sources cited |
| Human control | Two gates: after Diagnose (pick pain points) and after Judge (pick ideas) |
| Output | Markdown run folder + private artifact report page |
| Approach | A: orchestrator skill + per-stage subagents (chosen over single skill / separate skills) |

## Pipeline

```
/idea-gen "<industry>" --type <startup|automation|content>
  0 Intake    → industry, idea type, region, constraints (budget/skills/time)   → 00-intake.md
  1 Check     → 3 parallel research subagents: market & trends,
                players & pricing, complaints (Reddit/reviews/forums)          → 01-check.md
  2 Diagnose  → 8–15 pain points, each with evidence + severity (1–5)          → 02-diagnose.md
  ══ GATE 1: user selects pain points ══
  3 Ideate    → 15–25 ideas, each tagged `solves: P#`, shaped by idea type     → 03-ideas.md
  4 Judge     → fresh subagent scores each idea, reason before score           → 04-judge.md
  ══ GATE 2: user selects ideas (default top 3) ══
  5 Refine    → brief per idea: problem, solution, MVP, first customers,
                risks, next 3 steps                                            → 05-briefs.md
  6 Report    → private artifact page built from the run folder
```

### Judge rubric (1–5 each, reason first, weighted total)

| Criterion | Startup | AI automation | Content |
|---|---|---|---|
| Demand evidence | ✔ | ✔ | ✔ |
| Competition / gap | ✔ | ✔ | ✔ |
| Effort | MVP effort | build hours | effort per piece |
| Money | market size | value per client | lead/reach potential |
| Fit with constraints | ✔ | ✔ | ✔ |

## Files

```
~/.claude/skills/idea-gen/
  SKILL.md              orchestrator: intake, stage runs, gates, resume
  stages/check.md       research prompt (3 angles)
  stages/diagnose.md
  stages/ideate.md      per-type guidance
  stages/judge.md       rubric + weights per type
  stages/refine.md
  templates/report.html artifact page layout

<cwd>/runs/YYYY-MM-DD-<industry-slug>/
  00-intake.md … 05-briefs.md
```

## Data format

Each stage file: YAML front matter (machine-readable `items` with ids) + Markdown body (human-readable). Example:

```yaml
stage: diagnose
industry: dental clinics
idea_type: automation
items:
  - id: P3
    pain: "Front desk loses 20%+ of after-hours calls"
    evidence: ["<url>", "<url>"]
    severity: 4
```

## Error handling

- Existing stage file → stage skipped. `--resume <run>` continues; `--rerun <stage>` redoes one stage.
- Thin research (< ~5 sources) → Check flags it and asks to broaden or proceed.
- Each stage output validated for required fields; one retry on failure, then surface to user.

## Testing

Dry-run two contrasting cases (e.g. "dental clinics / automation", "indie coffee roasters / startup"). Check: sources cited, every idea traces to a pain point, score spread is non-trivial, briefs are readable.

## Out of scope (YAGNI)

Public web UI, multi-user accounts, cross-run idea database, Hermes Agent port (stage prompts are portable if needed later).
