# Handover: the agent team demo

Written 2026-12-25 for the next agent. Read this first, then `2026-12-25-one-person-company.md`, the current plan. `2026-12-25-agent-team-demo.md` is the older Sales-only plan.

## What Ramon wants

A public portfolio demo of a small company, "Brightfold Solar", run by one owner with 20 roles: 10 AI agents (Hermes) and 10 automations (n8n). It must be a **separate full-screen dashboard** like Client Desk and Mission Control, not a panel inside a portfolio page. It follows the 16-page AgentOS design Ramon sent, in the Tokari look, with animation and motion. Tokari is a paid template, so everything is our own code and icons.

## Where it stands

| Part | State |
|---|---|
| Full-screen 14-page dashboard (`/agent-demo`) | Built and live on `main` (Settings kept, API Keys & Billing dropped). All 5 departments / 20 roles (`10 AI agents`, `10 automations`), plus Integrations page showing all 6 live workflow apps and 14 additional tools from Ramon's connected n8n stack. |
| Hermes server (`srv2153036`) | All 10/10 tool-free `mc-demo-*` profiles provisioned on `openrouter/free` with `api_server: []` and `plugins.enabled: []`; `mc-demo-sales` updated with `replyMustAnswer`. `default` and `nash` untouched, no gateway restarts. |
| n8n credential & 6 workflows | `Hermes demo agents` (`uUfDry6XX471cMjo`, `httpHeaderAuth`) imported server-side and wired to `Start Run` and `Get Run` in `Ask an Agent` (`aBZjR0lVzNn8UeOP`). Auth verified `HTTP 200` from inside n8n container. All 6 demo workflows live and wired: `Ask an Agent` (`aBZjR0lVzNn8UeOP`), `Solar Quote Team` (`DBChvdivS4mh4PIU`), `Operations` (`3MQtAlaKVE91QJIS`), `Finance` (`bfsDemoFin000001`), `Marketing` (`bfsDemoMkt000001`), `Customer Care` (`bfsDemoCare00001`). |
| Google Sheets | All 5 Brightfold Solar workbooks created and seeded: `Price List` (`1KKsr4UCtZ4KL4IgFP5PSIb6LO75Xxqz9aqY9i_oVcFE`), `Operations` (`1IavuVMaMLh9-T9aVxw5XhH6Uknlt9akTu3blx0ikO1s`), `Finance` (`1bSMOERkhr7y3HXSN9gepSd3yI_0OQTB6mG2fSlJ9w3I`), `Marketing` (`1Rogl5gInQI8qElckMP9Lznj_EerfQueN4ocAbqfeAvY`), `Customer Care` (`1RF2Uq3YAmlAi8dsE6Qq5jRF9PFB8bSPYdUplxl2SpXw`). |
| Homepage teaser (`/#work-agents`) & Raijuu showcase | Live on `main` in both repos under "Multi-AI Agentic Workflow System", updated for all 5 departments / 20 roles. |
| Real AI runs | Phase 5 live Sales trial in progress. All 5 run files keep `draft: true` until real approved runs are recorded. |

## Next industry planned

After Brightfold Solar finishes Phase 5, the **next separate industry demo** will likely be an **Accounting firm** covering **Taxation** and **Financial Statements (FS)**, leveraging connected tools such as QuickBooks Online and Bill.com. Keep Brightfold Solar 100% solar-specific.

Everything on Phase 4 is in the worktree `.claude/worktrees/agent-team-demo` on branch `agent-team-demo`.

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

1. Import the three unpublished Phase 4 workflow JSONs (`integrations/n8n/{finance,marketing,customer-care}/*.json`) into live n8n pointing at `Ask an Agent` (`aBZjR0lVzNn8UeOP`), keeping `active: false`.
2. Confirm all 10 `mc-demo-*` Hermes profiles are provisioned on `root@189.31.32.41` (no gateway restart, `default` and `nash` untouched).
3. Run Phase 5 free-AI trials across separate days (20 requests/day budget, shared with Mission Control) and record one real run per department before removing `draft: true`.
4. Only remove `draft: true` and switch from sample data after real runs pass `runProblems()` cleanly.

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
