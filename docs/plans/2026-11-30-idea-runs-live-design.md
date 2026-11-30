# Live idea runs in the dashboard — Design

> **Superseded in part by** [idea runs v2](2026-11-30-idea-runs-v2-design.md): chat, Opus orchestration, the Automation pipeline and per-role models (`IDEA_MODEL` is now `IDEA_WORKER_MODEL`; the old name still works as a fallback).

**Date:** 2026-11-30
**Status:** Approved
**Builds on:** `2026-11-30-idea-generator-dashboard-design.md` (Ideas tab with Import)

## Purpose

Start an idea run from the dashboard, watch it go through research, diagnose, ideate, judge and refine, answer both gates in the dashboard, and read the output there. Ramon types an industry or his own idea; a worker on his Mac runs the `idea-gen` stages with Claude Code (his subscription, no API bill).

## Decisions

| Topic | Decision |
|---|---|
| Where the AI runs | Ramon's Mac, `claude -p` (Claude Code headless) |
| How stages run | Approach A: a Node worker runs each stage itself and handles the gates in code. The run folder is the source of truth, so a run resumes from its last finished stage |
| Worker lifecycle | launchd agent: starts at login, restarts on crash |
| Input | One text box: an industry *or* Ramon's own idea |
| Sections | The Ideas tab has two sections: **Automation** (`idea_type: automation`) and **Business ideas** (`idea_type: startup`). `content` stays CLI-only |
| Engagement link | "Add to engagement" only in Automation (the Opportunity Matrix is for client automation) |
| Output | Shown in the dashboard; no report artifact for dashboard runs |
| Look | Existing desk shell, glass cards, wallpaper; live stage bar, research feed, gate cards, score bars |

## Pieces

```
supabase/dashboard.sql         idea_runs gains status/input/stage/gate/answer/log/error; data defaults to {};
                               new table idea_worker (heartbeat)
idea-gen/scripts/intake.py     new arg mode: industry | idea (+ seed idea)
idea-gen/stages/*.md           check/ideate/judge read mode: own idea → competitor/demand research,
                               seed kept as I1, variants around it, judge scores all
idea-gen/scripts/build_run_json.py   --partial: build from whatever stage files exist (live feed)
scripts/idea-worker.mjs        NEW: poll, claim, run stages, gates, heartbeat, cancel, retry
scripts/idea-worker.test.mjs   NEW: node tests with a stub claude and fake Supabase
scripts/idea-worker-launchd.mjs  NEW: install / uninstall the launchd agent
package.json                   ideas:worker, ideas:worker:install, ideas:worker:uninstall
public/dashboard/index.html    adapter: idea_runs fields, polling, gate answer, cancel/retry, heartbeat
dashboard-src/app.js           Ideas tab: two sections, New run form, live run view, gates, output (resealed)
```

## Data

`idea_runs` row:

- `run` — run folder name (`YYYY-MM-DD-<slug>`), unique per owner
- `input` — `{text, mode: industry|idea, idea_type: automation|startup, region, constraints}`
- `status` — `queued · running · waiting_gate1 · waiting_gate2 · answered · done · failed · cancelled`
- `stage` — `intake · check · diagnose · ideate · judge · refine · report`
- `gate` — options waiting for Ramon: `{kind: pains|ideas, items: [...]}`
- `answer` — `{ids: [...]}` written by the dashboard
- `log` — `[{at, stage, msg}]`, one line per step
- `error` — message when failed
- `data` — partial run.json while running, full run.json when done (`format: idea-gen/run@1`)

`idea_worker` — one row per owner: `seen_at`, `version`. The dashboard shows "Worker offline · last seen …" when `seen_at` is older than 90 s.

RLS stays owner-only for the browser. The worker uses the Supabase service key from `.env.local` on the Mac (never in Vercel or git) and writes rows for `IDEA_OWNER_ID`. Imported runs (no `status`) keep working.

## Worker

1. Every 5 s: write heartbeat; pick one row with status `queued` or `answered`, claimed with a conditional update (`status=eq.queued` → `running`).
2. Run folder `runs/<run>/` in the repo (git-ignored). Existing stage files are skipped, so retry resumes.
3. Stage call: `claude -p "<SKILL_DIR>/stages/<stage>.md prompt" --model $IDEA_MODEL` in the run folder, allowed tools WebSearch, WebFetch, Read, Write, Bash limited to the skill's `uv run` scripts. Research runs the three angles in parallel, then `merge_check.py`. Timeout 15 min per stage.
4. After each stage: `validate_stage.py`; on errors re-run once with them; then fail. After `judge`: `score.py`.
5. Gates: write `gate` and `waiting_gate1|2`, stop. When status is `answered`, run `select_ids.py` with `answer.ids` and continue.
6. After every stage: `build_run_json.py --partial` → `data`, append `log`.
7. End: full `build_run_json.py` → `data`, status `done`.
8. Cancel: dashboard sets `cancelled`; the worker checks between stages and every 5 s during a stage and kills the child.

Default model `sonnet` (`IDEA_MODEL` in `.env.local`).

## Own-idea mode

Intake records `mode: idea` and `seed`. Check adds direct competitors and demand for the seed. Ideate keeps the seed as I1 (`seed: true`) and adds variants. Judge scores all the same way, so the seed's rank is honest. The output tags it "your idea".

## Dashboard

- **Sections:** a segmented control at the top of the Ideas tab: Automation · Business ideas. Each lists its own runs and has its own New run form (`idea_type` fixed by the section).
- **New run:** text ("An industry, or your own idea"), region, constraints, Run. Mode is chosen by a small toggle: Industry · My idea.
- **Run view:** header (input, type, status pill) and a 7-step stage bar (done green, current pulsing, waiting gate amber). Live research feed (findings with angle tag and source host). Gate card when waiting: Gate 1 checklist with severity dots and Top 3/5 buttons; Gate 2 ideas with score bars and judge reasons. Output: ranked ideas with score bars, "your idea" tag, briefs as cards, pains, sources; Add to engagement in Automation only.
- **Controls:** Cancel while running, Retry when failed, Remove.
- **Live:** polls every 3 s while a run is active and the tab is visible.
- **Notifications:** optional browser notification when a gate waits or a run finishes.
- **Fix:** the empty state gets the glass background (unreadable over the wallpaper today).

All run text is escaped; links only for http(s).

## Errors

Worker offline → banner with last seen; runs wait. Stage fails twice → `failed` with message, Retry resumes. Mac sleeps mid-stage → the child dies; on wake the worker sees `running` with a stale heartbeat from itself and re-queues it. Gate answers wait in Supabase.

## Testing

- pytest: intake modes, `build_run_json --partial`.
- node: worker with a stub `claude` writing fixture stage files and a fake Supabase: claim, both gates, validation retry, fail, cancel, resume.
- Live: one Automation run and one Business idea run from the dashboard, Ramon answering both gates.

## Out of scope

Running on Vercel or the API; several workers; editing stage output in the browser; content-type runs in the dashboard.
