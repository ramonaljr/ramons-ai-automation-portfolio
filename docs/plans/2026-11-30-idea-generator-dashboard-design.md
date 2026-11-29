# Idea Generator in the client dashboard — Design

**Date:** 2026-11-30
**Status:** Approved

## Purpose

Move the `/idea-gen` Claude Code skill into this repo and give its runs a home in the private client dashboard (`/dashboard`): a new **Ideas** tab that lists runs, shows each run's ranking, briefs, pain points and sources, and sends a chosen idea into a client engagement's Opportunity Matrix.

## Decisions

| Topic | Decision |
|---|---|
| Home | This repo (AI Automation Portfolio), not Vallejera Capital: the dashboard already holds client engagements and the Opportunity Matrix |
| Where runs happen | Still in Claude Code (`/idea-gen`, Claude subagents with live web search). The dashboard only shows and uses runs |
| Getting runs in | Import button: the skill writes `run.json`; the tab imports the file. No keys on the machine |
| Engagement link | "Add to engagement" appends an Opportunity Matrix row to the chosen engagement |
| Look and settings | The tab lives inside the existing desk shell, so it uses the same nav, theme, Wallpaper and Glass settings |

## Pieces

```
idea-gen/                     skill (moved here with history; ~/.claude/skills/idea-gen links to it)
  scripts/build_run_json.py   NEW: run folder → run.json (versioned), tested
  SKILL.md                    report step also writes run.json
supabase/dashboard.sql        NEW table public.idea_runs (owner-only RLS, like engagements)
public/dashboard/index.html   adapter maps the db "ideas" collection → idea_runs; payload resealed
scripts/seal-dashboard.mjs    NEW: seals the app script into #rv-payload with the key from .env.local
Artifact "Automation Client Playbook"   source of the desk app; gains the Ideas tab
```

## App source

The live desk (with Projects and Calendar) exists only sealed in `#rv-payload`; the "Automation Client Playbook" artifact is an older copy. So `scripts/seal-dashboard.mjs` gets two commands: `unseal` decrypts the live payload into git-ignored `dashboard-src/app.js`, and `seal` encrypts it back into `public/dashboard/index.html`. The key is read from `DASHBOARD_CONTENT_KEY` in `.env.local`, which Ramon fills in; it is never printed. The Ideas tab is written into `dashboard-src/app.js`. The repo is public, so plain app source is never committed.

## run.json

`{ "format": "idea-gen/run@1", "run": "<run folder name>", "date", "intake": {...}, "findings": [...], "pains": [...], "selected_pains": [...], "ideas": [...], "ranking": [{id, total, scores, reasons}...], "selected_ideas": [...], "briefs": [...] }` — built from the same stage files `build_report.py` reads.

## Ideas tab

- **Runs list:** a card per run: industry, idea type, date, top idea and score. Empty state: "Run /idea-gen, then Import".
- **Run view:** ranked ideas table (rank, title, solves, total, five scores; briefed ideas marked), briefs in rank order, pain points with linked evidence, sources.
- **Import:** file input reads `run.json`, checks `format` and required fields, saves one record. Re-importing the same `run` updates it.
- **Add to engagement:** pick an engagement; appends an Opportunity Matrix row. Impact from demand and money, difficulty as the inverse of effort (both on the matrix's existing scale); hours left blank for Ramon, so Quick-win hours stays honest. Only `opps` is written.

All text from a run is rendered as text (escaped), never markup.

## Errors

Wrong or old file → message in the tab, nothing saved. Signed out → the existing `/login` redirect. A failed save shows the desk's existing toast.

## Testing

- pytest for `build_run_json.py` against fixture runs, including the dental and coffee runs.
- Artifact: both runs imported, one idea added to a test engagement, wallpaper and glass settings applied to the tab.
- Site: local preview — login, unseal, Ideas tab, import, add to engagement.

## Out of scope

Starting runs from the dashboard; auto-upload from the CLI; editing runs in the browser.
