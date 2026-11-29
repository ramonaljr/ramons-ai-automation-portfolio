---
name: idea-gen
description: Generate evidence-backed ideas for an industry through staged check, diagnose, ideate, judge and refine steps with two human gates, then publish a report page. Use when the user runs /idea-gen or asks for startup, AI-automation or content ideas for an industry.
---

# Idea Generator

`SKILL_DIR` = the folder containing this file. Its real path can contain spaces, so always quote it. Scripts run as:
`uv run --with pyyaml python "$SKILL_DIR/scripts/<name>.py" ...`

## Arguments
`/idea-gen "<industry>" [--type startup|automation|content] [--resume <run-folder>] [--rerun <stage>]`

## Run folder
`./runs/YYYY-MM-DD-<industry-slug>/`. **If a stage file already exists, skip that stage** (that is how `--resume` works). A gate is done only when its `selected` key is in the front matter: on resume, if `02-diagnose.md` or `04-judge.md` exists without `selected`, run that gate before going on (for Gate 2, re-run `score.py` first; it is idempotent).

`--rerun <stage>` deletes that stage's file and every later one, then continues. Files: intake=`00-intake.md`, check=`01-check.md`, diagnose=`02-diagnose.md`, ideate=`03-ideas.md`, judge=`04-judge.md`, refine=`05-briefs.md`.

## Subagent prompts
Every stage subagent gets: the absolute run folder path, and "Read `$SKILL_DIR/stages/<stage>.md` (substitute the real absolute path) and follow it." Check subagents also get their angle.

## After every stage file
Run `uv run --with pyyaml python "$SKILL_DIR/scripts/validate_stage.py" "<file>"`.
- On errors, send the errors back to the same stage subagent once and ask it to fix the file.
- If an error says "sibling file ... (not your file)", the problem is an earlier stage: re-run that earlier stage instead (as `--rerun` would), then redo this one.
- If it still fails, show the errors to the user and stop.

## Stages

**0 Intake.** AskUserQuestion, one at a time, skipping anything given in args: idea type, region, constraints (budget / skills / time). Write `00-intake.md` with front matter `stage: intake`, `industry`, `idea_type`, `region`, `constraints`.

**1 Check.** Launch 3 Agent subagents IN PARALLEL (one message), angles `market`, `players`, `complaints`. Merge:
1. Each returns a bare YAML list, possibly with a first line `# COVERAGE WARNING: ...`.
2. Concatenate the three lists and renumber ids S1..Sn in order.
3. Write `01-check.md`: front matter `stage: check`, `industry`, `items:` (the merged list), then a body starting `# Research — <industry>`. Put any coverage warnings under `## Coverage warning` in the body.
4. Validate the file.
5. If total findings < 5, tell the user and ask (AskUserQuestion): broaden the industry, or continue.

**2 Diagnose.** One subagent, `diagnose` → `02-diagnose.md`.

**GATE 1.** Show the pain point table. AskUserQuestion (multiSelect), recommending the top severities. Add `selected: [P#, ...]` to the `02-diagnose.md` front matter, keeping every other key. Safe way:
`uv run --with pyyaml python -c "import sys,yaml;p=sys.argv[1];_,fm,body=open(p).read().split('---\n',2);m=yaml.safe_load(fm);m['selected']=sys.argv[2].split(',');open(p,'w').write('---\n'+yaml.safe_dump(m,sort_keys=False,allow_unicode=True)+'---\n'+body)" "<run>/02-diagnose.md" P1,P4`

**3 Ideate.** One subagent, `ideate` → `03-ideas.md`.

**4 Judge.** A NEW subagent (fresh context), `judge` → `04-judge.md`. Then, in this order:
1. Validate the file.
2. Run `score.py "<run>"` (computes totals, ranks, appends the ranking table; preserves extra front matter keys, so re-running later is safe).
3. Gate 2.

**GATE 2.** Show the ranking table. AskUserQuestion (multiSelect, top 3 recommended). AFTER `score.py`, add `selected: [I#, ...]` to the `04-judge.md` front matter with the same snippet as Gate 1 (target `04-judge.md`).

**5 Refine.** One subagent, `refine` → `05-briefs.md`.

**6 Report.** Fill `$SKILL_DIR/templates/report.html` by replacing each placeholder with HTML built from the run files (escape all text):
- `{{INDUSTRY}}`, `{{IDEA_TYPE}}`, `{{DATE}}`: from intake and today's date.
- `{{BRIEFS}}`: one `<article class="card">` per brief in `05-briefs.md` (title from `03-ideas.md`, total score from `04-judge.md`).
- `{{RANKING_TABLE}}`: a `<table>` of the scored ideas from `04-judge.md`, ranked.
- `{{PAIN_TABLE}}`: a `<table>` of pain points with severity and their evidence, each S# linked to its source URL.
- `{{SOURCES}}`: `<li>` per finding in `01-check.md`, linking its URL.

Save the result as `<run>/report.html`. Read the claude-artifacts `guide` (pages topic) before publishing, then publish the file as a private artifact. Give the user the link and the run folder path.

## Rules
- Findings go in files, not chat; in chat give a one-line status per stage.
- Never invent sources. Never do Judge's scoring yourself.
