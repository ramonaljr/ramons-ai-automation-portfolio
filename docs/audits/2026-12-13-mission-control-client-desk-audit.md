# Mission Control and Client Desk audit

Date: 2026-12-13. Checked against what is live: ramonvallejera.com (signed in, 1440×900 and 375×812), Supabase `nxbfcovozqhxkhuttbtu`, n8n, and `origin/main` (b44e044). Previous scorecard: `docs/mission-control-scorecard.md` on main (Dec 11).

**Health:** type check clean; 280/280 Mission Control tests and 178/178 other unit tests pass; every `/api/mission-control/*` route refuses anonymous callers (401/405/429); the Hermes worker polled two minutes before the check and dispatch is on.

## P1: broken or misleading

1. **Work waiting for you is hidden.** 3 agent outputs are `submitted` (waiting for your review), but Overview says "Waiting on you: Nothing", Live runs says "Needs you 0", and Tasks says "Pending approvals 0". Only the Agents scorecard ("Pending review 3") shows them.
2. **Each daily lead-finder failure becomes a stuck mission.** n8n `PiP3LN9SMw9KixWu` (Client Lead Finder, OpenStreetMap) has failed both scheduled runs (Dec 11 and 12, 12:00 UTC, "Bad gateway" at Find Businesses). Each failure opens an "Automation recovery" mission, and Hange (engineering-data) blocks on it ("no usable output", or "exceeded the worker time limit"). Nothing merges repeat failures of the same workflow, so a new mission will pile up every day.
3. **The status pill says "All systems operational" while things are broken:** Apps 0/8, 2 missions blocked, Errors 5, and the agent tools are off.
4. **The Tools list shows every tool switched on, but none can run.** The n8n agent-tools workflows (runner `j6uuEsrbovoLI6Mi`, MCP `y8oQ9gIMpOa0B2hq`) have been inactive since Dec 7. Agents have made 0 tool calls, saved 0 memories and run 0 consults.
5. **The Client Desk source has split.** The live page is edited by unsealing it to `dashboard-src/app.js` (git-ignored, only on this Mac) and sealing it again with `scripts/seal-dashboard.mjs`. `~/Developer/client-playbook` has not changed since Nov 23. Rebuilding from that repo would wipe two weeks of work, including the Ideas tab. If this Mac is lost, the only copy of the current source is the encrypted page.
6. **Placeholder clients drive the whole desk.** Fernhill and Braewick make the desk say "11 overdue" and "23d late", and the welcome card says "Next up: Build & Test" (Projects says Fernhill is at stage 3 of 8). The Leads tables are empty (`cd_leads`, `cd_outreach`, `cd_upwork_proposals` and `cd_scorecard` all have 0 rows) because the Lead Finder writes to a Google Sheet, not the Leads inbox.

## P2: numbers that disagree

| What | Where it disagrees |
| --- | --- |
| Blocked agents | Agents header 3; filter row 2 blocked + 1 error; Agent Map shows all idle; Bot City shows 1 stuck (Hange) |
| Agent runs | Overview and Agent Map 21; Runs page 13 (matches the database) |
| Readiness | Cockpit 71%, health ring 41% then 71% seconds later; the worker reports all 10 profiles ready; `mc_agents.check_result` is empty for every agent |
| Success rate | Integrity 86% then 76%; acceptance 50%; collective success 70% |
| Task board | Pill "2 To Do", but the To Do column is empty (the 2 are in Backlog) |
| Blocked step | Run rail status shows `hermes-agent` (the model name), not "blocked"; the DAG badge says "Running · 0 of 3" on a blocked mission |
| ClickUp connector | "NOT VERIFIED" next to "latest: verified"; Settings "8/8 enabled" vs header "Apps 0/8" |
| Content | "Agents writing 2" with 0 docs |
| Mission logs | Your cancels and rejections are credited to Erwin (Operations) |
| Templates | Nav badge 23; page says "All 20" |
| Desk Overview | "Next milestone 0 days" next to "No milestone set" |

## P3: layout and visuals

- **Mission Control nav at 1440px:** Content, Product Suite and Subscriptions sit behind a hidden horizontal scroll (`.mc-nav` 376px wide, 444px of content, no hint). The active label clips ("Herme").
- **Mission Control on mobile:** the header pills overlap the "Mission Control" title; the bottom tab bar wraps to two rows (Suite, Subs); the round compass button covers "Docs".
- **Text on the wallpaper is unreadable:** "Live: cards move as soon as the work changes" (Tasks), the Tools section labels (Engine, Research, Documents), and "Worker idle" (Desk → Ideas).
- **Switching views keeps the old scroll position,** so a new view opens part-way down.
- **Settings:** "Save limits" and "Reload" look like plain text, not buttons; the Live Hermes Profiles rows are cut off ("No model repo…").
- **Overview:** a large empty gap before the footer.
- **Client Desk:** the wallpaper shows a fan-page watermark ("Seiyuu 101 · MIKU ITOU"); the face behind the cards hurts contrast on the Checklist and Workload tiles; the top bar is see-through, so calendar text shows behind the nav icons on scroll.
- **Desk Timeline:** overdue tasks have no bar in the current window, so what is late is the least visible.
- **Desk Calendar:** doesn't show Calendly bookings ("0 meetings").
- **Desk on mobile:** 4 of 11 tab icons are off-screen with no hint; the red Delete (client) button sits right under the client picker.
- **Sign-in page:** about 2 seconds of blank, faded screen before the form appears.

## Overlap

- Five ways to start a mission: New mission, Ask Hermes, AI Console slash commands, Deploy Swarm and the command drawer.
- The connector list appears twice: in the Schedule view and in the Apps window.
- Playbook phase 1 "Find & Qualify" is ticked per client, but prospecting happens before there is a client, and the Leads tab now covers it.

## Not yet live (known, unchanged since Dec 8)

- Agent tools credentials and activation (Ramon steps §1); connector credentials (§2).
- Task agents Kurono, Kato, Reika and Nishi (`mc-t-1`…`mc-t-4`) are still drafts. No agent has a daily token budget, so the budget breaker never trips; the daily USD limit is "No limit".
- 0 schedules, 0 Brain notes, 0 library docs, 0 Product Suite projects.
- Subscriptions: 7 of 9 have no renewal date, so "Renewing in 30 days: 0" can't warn about them. Railway ($5 a month) is still paid; check whether anything still runs there.
- Supabase: leaked-password protection is off (Auth settings). The other advisor warnings are by design: key-checked functions and server-only tables.

## Housekeeping

- This checkout is on `mission-control/close-gaps`, 57 commits behind `origin/main`.
- There are 13 `.claude/worktrees` and 11 antigravity worktrees, many probably stale.

## Suggested order

1. Show submitted outputs in "Waiting on you" and in the Pending approvals count (P1.1).
2. Merge repeat incidents for the same workflow into one mission, and fix or pause the Lead Finder; point it at `/api/client-desk/leads` so the Leads tab fills (P1.2, P1.6).
3. Make the status pill and the Tools toggles reflect reality: degraded when missions are blocked or apps are unverified; tools marked "not connected" while their workflow is off (P1.3, P1.4).
4. Version the desk source: commit an encrypted or private copy of `dashboard-src/app.js`, or move the edit flow back into `client-playbook` (P1.5).
5. Use one shared definition for runs, blocked and readiness counts (P2).
6. Fix the nav overflow on desktop and mobile, the contrast issues and the scroll reset (P3).
