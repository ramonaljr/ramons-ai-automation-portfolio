# Handover: the agent team demo

Written 2026-12-25 for the next agent. Read this first, then `2026-12-25-one-person-company.md`, the current plan. `2026-12-25-agent-team-demo.md` is the older Sales-only plan.

## What Ramon wants

A public portfolio demo of a small company, "Brightfold Solar", run by one owner with 20 roles: 10 AI agents (Hermes) and 10 automations (n8n). It must be a **separate full-screen dashboard** like Client Desk and Mission Control, not a panel inside a portfolio page. It follows the 16-page AgentOS design Ramon sent, in the Tokari look, with animation and motion. Tokari is a paid template, so everything is our own code and icons.

## Where it stands

| Part | State |
|---|---|
| Dashboard preview, 16 pages | Done. Ramon has seen it and has **not said yes to the design yet** |
| Real dashboard in the site | Not started |
| Sales and Operations workflows in n8n | Built, unpublished, tested with pinned sample data only |
| Sales and Operations screen in the homepage's third tab and on `/agent-demo` | Built. The run data can be reused; the dashboard replaces the panel |
| Finance, Marketing, Customer care | Designed in the preview, not built |
| Real AI runs | None. Both run files say `draft: true` |

Everything is on the local branch `agent-team-demo`, in the worktree `.claude/worktrees/agent-team-demo`. It has not been pushed, merged or deployed.

## The preview

- Open: `docs/plans/2026-12-25-dashboard-preview.html`. It needs no server.
- Edit: `docs/plans/dashboard-preview/template.html`, never the built file.
- Rebuild and check, from the worktree root:

```bash
node docs/plans/dashboard-preview/build.mjs "$PWD" docs/plans/dashboard-preview/template.html "$PWD/docs/plans/2026-12-25-dashboard-preview.html"
node docs/plans/dashboard-preview/check.mjs "$PWD" "$PWD/docs/plans/2026-12-25-dashboard-preview.html" /tmp flow
```

Replace `flow` with `1440`, `1100`, `768` or `375` to check every page at that width. Those runs save pictures into the folder given before it. `"x"` should be 0 and the list at the end of each line empty. `clip` lists shortened text and hidden labels, which are mostly intended.

Last results: no script errors or sideways scrolling at all four widths, and all 11 click-through checks passed. Not checked: other browsers, a screen reader, or a real phone.

All numbers are made up. Hand-off totals come from one sample week (`WEEK`, 288 in total); scores, billing and message counts are plain examples. Buttons such as "New agent" and "Export" only show a message.

## Next steps

1. Get Ramon's yes on the preview. If it feels too busy, the suggestion made to them was to drop API Keys, Billing and Settings first.
2. Update "The screen" in the plan. It still says "No charts, sidebars or activity feeds", which Ramon's dashboard request replaced.
3. Search UI Stacks before writing UI (see `AGENTS.md`). Do not install its `badge`: it would overwrite ours.
4. Build the real dashboard with Sales and Operations: its own full-screen page without the portfolio header, open to anyone, with a button in the homepage's third tab (`#work-agents`). It says **9 roles** at this stage. Reuse `src/content/agent-runs/` and `src/lib/agent-run.ts`.
5. Show Ramon. Finance, Marketing and Customer care come next, then the free AI, then publishing. This order was agreed with Ramon, who wants to see each stage first.

## What needs Ramon

- The new n8n credential for the agents. Ramon enters the key; the `Start Run` and `Get Run` nodes in "Ask an Agent" have no credential until then.
- A yes before six more agents are added to the live Hermes server.
- Answering the Slack approval forms during real runs.
- Any paid AI, and any push, merge or deploy.

## Rules already agreed

- Say "20 roles", never "20 AI agents". Label sample work as sample. Do not claim live agents.
- Do not publish while a run on the page has `draft: true`. `pnpm test:demos` last gave 87 passes and 2 failures; those 2 are on purpose and guard this.
- Never plant a mistake in a prompt to get a "sent back" step. If none happens in a real run, tell Ramon.
- Plain words, and no em dashes in visible text. Ramon is an "AI Automation Specialist", not a developer or engineer.
- Free AI is limited to 50 requests a day, shared with Mission Control. Use at most 20 a day for trials.
- Leave the live Hermes `default` and `nash` profiles alone, and do not restart the gateway.
- Ramon edits this repo at the same time: stage named files only, and run production builds only in the worktree.

## Known gaps

- Never tested: real Hermes answers, the Slack form, the Gmail draft, real sheet reads and writes from n8n, and one workflow calling another live. "Ask an Agent" may need publishing for that.
- Operations: two approvals within about a second can book the same day, renamed Job log columns are not caught, and there is no holiday calendar.
