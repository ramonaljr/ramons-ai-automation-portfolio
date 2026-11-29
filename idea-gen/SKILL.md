---
name: idea-gen
description: Generate evidence-backed ideas for an industry through staged check, diagnose, ideate, judge and refine steps with two human gates, then publish a report page. Use when the user runs /idea-gen or asks for startup, AI-automation or content ideas for an industry.
---

# Idea Generator

`SKILL_DIR` = the folder containing this file. It is NOT a shell variable: write the real absolute path, quoted (it can contain spaces), into every command and subagent prompt. Shell variables do not persist between Bash calls. Scripts run as:
`uv run --with pyyaml python "<SKILL_DIR>/scripts/<name>.py" ...`

## Arguments
`/idea-gen "<industry>" [--type startup|automation|content] [--resume <run-folder>] [--rerun <stage>]`

## Run folder
`./runs/YYYY-MM-DD-<industry-slug>/`.
- New run and that folder already exists (no `--resume`): ask whether to resume it or start fresh in `<folder>-2` (then `-3`, …).
- **If a stage file already exists, skip that stage** (that is how `--resume` works). On resume, first validate every existing stage file once; if one fails, `--rerun` from that stage.
- A gate is done only when its `selected` key is in the front matter: if `02-diagnose.md` or `04-judge.md` exists without `selected`, run that gate before going on (for Gate 2, re-run `score.py` first; it is idempotent).
- `--rerun <stage>` deletes that stage's file, every later one, and `report.html`, then continues. Files: intake=`00-intake.md`, check=`01-check.md`, diagnose=`02-diagnose.md`, ideate=`03-ideas.md`, judge=`04-judge.md`, refine=`05-briefs.md`.

## Subagent prompts
Every stage subagent gets: the absolute run folder path, and "Read `<SKILL_DIR>/stages/<stage>.md` and follow it." Check subagents also get their angle.

## After every stage file
Run `uv run --with pyyaml python "<SKILL_DIR>/scripts/validate_stage.py" "<file>"`.
- On errors from a subagent's file, send the errors back to that same subagent once and ask it to fix the file.
- Files you write yourself (intake, the merged check file): fix them yourself.
- If an error says "... (not your file)", the problem is an earlier stage or a skipped gate: fix that first (re-run the stage or run the gate), then redo this one.
- If it still fails, show the errors to the user and stop.

## Stages

**0 Intake.** AskUserQuestion, one at a time, skipping anything given in args: idea type, region, constraints (budget / skills / time). Write the file only with:
`uv run --with pyyaml python "<SKILL_DIR>/scripts/intake.py" "<run>" "<industry>" <idea_type> "<region>" "<constraints>"`
(it YAML-quotes everything; empty region/constraints become "none").

**1 Check.** Launch 3 Agent subagents IN PARALLEL (one message), angles `market`, `players`, `complaints`. Merge:
1. Each returns a bare YAML list, possibly with a first line `# COVERAGE WARNING: ...`. Pull that line out BEFORE parsing (YAML drops comments).
2. Concatenate the three lists and renumber ids S1..Sn in order.
3. Write `01-check.md` with `yaml.safe_dump` (front matter `stage: check`, `industry`, `items:`), then a body starting `# Research — <industry>`, with any coverage warnings under `## Coverage warning`.
4. Validate the file.
5. If total findings < 5, tell the user and ask (AskUserQuestion): broaden the industry, or continue. To broaden: ask for the broader industry, re-run intake.py with it, then `--rerun check`.

**2 Diagnose.** One subagent, `diagnose` → `02-diagnose.md`.

**GATE 1.** Show the pain point table (id, pain, severity). AskUserQuestion allows only 4 options per question, so ask ONE question with options like "Top 5 by severity (Recommended)" and "Top 8 by severity", each option's description listing its ids; the user can pick Other to type their own ids (e.g. `P1,P4,P7`). Then record it:
`uv run --with pyyaml python "<SKILL_DIR>/scripts/select_ids.py" "<run>/02-diagnose.md" P1,P4,P7`
It rejects unknown or empty ids; on ERROR, show it and ask again.

**3 Ideate.** One subagent, `ideate` → `03-ideas.md`.

**4 Judge.** A NEW subagent (fresh context), `judge` → `04-judge.md`. Then, in this order:
1. Validate the file.
2. Run `score.py "<run>"` (computes totals, ranks, appends the ranking table; preserves extra front matter keys).
3. Gate 2.

**GATE 2.** Show the ranking table with each idea's title. Ask the same way as Gate 1 (e.g. "Top 3 (Recommended)", "Top 5", or Other for typed ids), then:
`uv run --with pyyaml python "<SKILL_DIR>/scripts/select_ids.py" "<run>/04-judge.md" I2,I7,I4`

**5 Refine.** One subagent, `refine` → `05-briefs.md`.

**6 Report.** Fill `<SKILL_DIR>/templates/report.html`, replacing EVERY occurrence of each placeholder (INDUSTRY appears twice) with HTML built from the run files. HTML-escape all text, then turn URLs into `<a href>` links and numbered lines into `<ol>`:
- `{{INDUSTRY}}`, `{{IDEA_TYPE}}`, `{{DATE}}`: from intake and today's date.
- `{{BRIEFS}}`: one `<article class="card">` per brief in `05-briefs.md`, in rank order (title from `03-ideas.md`, total from `04-judge.md`).
- `{{RANKING_TABLE}}`: `<table>` of all scored ideas from `04-judge.md`, ranked: rank, title, solves (P#), total, the five scores.
- `{{PAIN_TABLE}}`: `<table>` of pain points with severity and evidence, each S# linked to its source URL; mark the Gate 1 selections.
- `{{SOURCES}}`: `<li>` per finding in `01-check.md`, linking its URL.

Save as `<run>/report.html`. Read the claude-artifacts `guide` (pages topic) before publishing, then publish it as a new private artifact with `publish_files` (`report.html` served `as` `index.html`). Give the user the link and the run folder path.

## Rules
- Findings go in files, not chat; in chat give a one-line status per stage.
- Never invent sources. Never do Judge's scoring yourself.
