# Mission Control scorecard

Scored against the Agent OS prompt (20 steps), Dec 11. "Built" means the code and database exist. "Live" means it has actually run on the production database. Scores are out of 5 and count both.

| Step | Built | Live | Score | What holds it back |
| --- | --- | --- | --- | --- |
| 4 Data model | Yes, with row level security | Yes | 4 | None for now |
| 6 Login and owner gate | Yes, owner-only Supabase sign-in | Yes | 4 | Password sign-in, no emailed code |
| 7 Engines and routing | Hermes only (by choice); Nash plans routes | No Hub mission has run | 2 | Nash fails the tool check, so it can't plan |
| 8 Key vault | Keys stay in Hermes profiles and n8n credentials; worker keys stored as digests | Yes | 3 | No in-app Connections page, by design |
| 9 Agents, Bot City, Board, sub agents | Yes | 9 of 10 agents fail the tool check; the 4 task agents are drafts | 2 | Hermes profiles expose toolsets the policy refuses |
| 10 Brain (shared memory) | Yes | 0 memories written | 2 | Needs agent runs |
| 11 Tools and skills registry | Yes, with an approval catalog | 3 skills approved; 0 tool calls | 2 | The two n8n tool workflows are inactive |
| 12 Product suite | Yes | 0 projects | 3 | Not used yet |
| 13 Challenge, 14 Thumbnail Studio | Dropped at the owner's request | | n/a | |
| 15 Subscriptions, runs, overview | Yes | 7 runs, last on Dec 6 | 3 | The header can say "Hermes offline" while the worker is polling |
| 16 Approvals | Yes | 1 action verified | 4 | Approve buttons for different queues sit close together |
| 17 Security | Yes, with an attack test suite and secret scan | Yes | 4 | None for now |
| 18 Hosting | Vercel and Supabase | Yes | 4 | None for now |
| 19 Gates | Types, unit tests and secret scan pass; browser tests added | Partly | 2 | Lint has about 1,057 older errors; browser tests need a machine that can download Chromium |
| 20 Build loop | This scorecard is the first one | | n/a | |

## Verdict

The design is a real multi-agent system: a planner (Nash) splits work, specialists consult each other, task agents can be started from approved skills, and anything that sends or spends waits for approval. It is not running live yet. Agents ran 7 times, all before Dec 7, and no agent has used a tool, saved a memory or consulted another.

## What unblocks it, in order

1. On the Hermes host, run `integrations/hermes/mission-control/align-agent-toolsets.sh` (dry run first), then `worker.mjs --check --report`. Every agent should report `passed`.
2. In n8n, bind the credentials for the two Mission Control tool workflows, set the MCP bearer and the tool log key, and activate them. Then run `attach-agent-tools.sh` and switch the worker to `read_safe_write`.
3. Run one Ask Hermes mission from the Hub and approve its route plan.
4. Run `pnpm test:e2e` on a machine with Chromium, and redo this scorecard.
