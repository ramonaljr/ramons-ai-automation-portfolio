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

**1 Check.** Launch 3 Agent subagents IN PARALLEL (one message), angles `market`, `players`, `complaints`. Each writes `<run>/check-<angle>.yaml` and replies `written`. When all three are done:
1. Merge only with `uv run --with pyyaml python "<SKILL_DIR>/scripts/merge_check.py" "<run>"`. It renumbers ids S1..Sn, keeps coverage warnings, writes `01-check.md` and moves the raw files to `<run>/raw/`. On `ERROR: missing ...`, re-run that one researcher; on a YAML error, send it back to that researcher once.
2. Validate the file.
3. If total findings < 5, tell the user and ask (AskUserQuestion): broaden the industry, or continue. To broaden: ask for the broader industry, re-run intake.py with it, then `--rerun check`.

**2 Diagnose.** One subagent, `diagnose` → `02-diagnose.md`.

**GATE 1.** Show the pain point table (id, pain, severity). AskUserQuestion allows only 4 options per question, so ask ONE question with options like "Top 5 by severity (Recommended)" and "Top 8 by severity", each option's description listing its ids; the user can pick Other to type their own ids (e.g. `P1,P4,P7`). Then record it:
`uv run --with pyyaml python "<SKILL_DIR>/scripts/select_ids.py" "<run>/02-diagnose.md" P1,P4,P7`
It rejects unknown or empty ids; on ERROR, show it and ask again.

**3 Ideate.** One subagent, `ideate` → `03-ideas.md`.

**4 Judge.** First run `uv run --with pyyaml python "<SKILL_DIR>/scripts/blind_ideas.py" "<run>"` to write `judge-input.yaml` and `judge-intake.yaml`. Then a NEW subagent (fresh context), `judge` → `04-judge.md`. Then, in this order:
1. Validate the file.
2. Run `score.py "<run>"` (computes totals, ranks, appends the ranking table; preserves extra front matter keys).
3. Gate 2.

**GATE 2.** Show the ranking table with each idea's title. Ask the same way as Gate 1 (e.g. "Top 3 (Recommended)", "Top 5", or Other for typed ids), then:
`uv run --with pyyaml python "<SKILL_DIR>/scripts/select_ids.py" "<run>/04-judge.md" I2,I7,I4`

**5 Refine.** One subagent, `refine` → `05-briefs.md`.

**6 Report.** Build it only with:
`uv run --with pyyaml python "<SKILL_DIR>/scripts/build_report.py" "<run>"`
It fills `templates/report.html` from the run files (escaped text, linked URLs and S# ids, briefs in rank order, Gate selections marked) and writes `<run>/report.html`. On ERROR, show it and stop. Read the claude-artifacts `guide` (pages topic) before publishing, then publish it as a new private artifact with `publish_files` (`report.html` served `as` `index.html`).
Then write the dashboard file with `uv run --with pyyaml python "<SKILL_DIR>/scripts/build_run_json.py" "<run>"` (writes `<run>/run.json`; import it in the dashboard's Ideas tab).

Give the user the link, the run folder path, and the run.json path.

## Dashboard runs (v2)

The CLI flow above still works unchanged. Runs started from the dashboard differ in four ways:
- Intake is a chat (`stages/intake-chat.md`) instead of the CLI questions.
- Each stage is orchestrated by one Opus session that delegates to subagents (`stages/orchestrator.md`, `stages/agents.json`).
- Automation runs follow their own stage list from `scripts/next_stage.py`: check, map, problems, gate1, design, impact, gate2, briefs, exports (Business runs keep the stages above).
- They produce workflow exports for n8n, Make and Zapier (`scripts/exports.py`).

## Outcome automation runs (v3)

An automation intake with `flow: outcome` runs the outcome pipeline (`next_stage.py --pipeline` prints `outcome`): intake, research (`01-research.md`), map (`02-map.md`), targets (stop 1), design (`04-design.md`), impact (`05-impact.md`), build (stop 2), briefs (`06-briefs.md`), exports, report. Stage prompts are `stages/auto-*.md`.
- `targets.py propose <run>` prints proposed targets; `targets.py apply <run> <json>` writes them into `02-map.md` (exit 1 on invalid input).
- `score_auto.py <run>` computes payback and outcome per build hour in `05-impact.md`. The model never writes those keys.
- `build_run_json.py <run>` writes `run.json` as `idea-gen/auto@2`.

## Rules
- Findings go in files, not chat; in chat give a one-line status per stage.
- Never invent sources. Never do Judge's scoring yourself.
