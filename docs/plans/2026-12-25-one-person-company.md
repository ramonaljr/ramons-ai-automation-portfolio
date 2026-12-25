# One-person company with 20 roles

**Status:** approved by Ramon on 25 December 2026, with one change: the free AI runs come last, after all five departments are built.

**Goal:** Grow the agent team demo into a sample solar company run by one person. Ten roles are AI agents, ten are plain n8n automations, and the owner approves anything that goes out.

**Builds on:** [the agent team demo plan](2026-12-25-agent-team-demo.md). That work becomes the Sales department and carries on.

![The first screen: the owner and five departments](2026-12-25-one-person-company-preview.png)

The picture shows the finished company.

---

## The roles

AI is used only where something must be read, written or judged. Fixed rules run in n8n.

| Department | What visitors watch | AI agents | Automations |
| --- | --- | --- | --- |
| **Sales** | Quote request to approved reply | Lead, Research, Sales, Checking | Price check |
| **Operations** | Accepted quote to booked job | Crew notes | Site visit booking, Parts ordering, Permit reminders |
| **Finance** | Booked job to paid invoice | Monthly summary | Deposit invoice, Payment follow-up, Expense log |
| **Marketing** | Finished job to approved post | Content writer, Review replies | Post scheduler |
| **Customer care** | Customer question to approved answer | Support replies, Feedback summary | Follow-up messages, Warranty reminders |

One made-up customer links them: Dana's quote is accepted, the job is booked, the invoice is paid, a post is written about it, and Dana asks a question later.

## The screen

- **Homepage teaser (`/#work-agents`):** shows Brightfold Solar with the role count computed from `RUNS` (9 built roles in Stage 1: 5 AI agents, 4 automations), a clear sample-data label, a primary link to `/agent-demo`, and a direct link to `/agent-demo#task:sales-dana` to watch Dana's quote get checked and fixed.
- **Full-screen standalone dashboard (`/agent-demo`):** 14 sidebar pages in a warm stone, ink, and lime look (`Dashboard`, `AI Agents`, `Conversations`, `Workflows`, `Task Board`, `Knowledge Base`, `Prompt Library`, `Integrations`, `Automations`, `Analytics`, `Team Members`, `Notifications`, `Audit Logs`, and `Settings`). API Keys and Billing are removed for Stage 1.
- **Two-level Workflows:**
  - **Level 1 (Department Agent Swarm):** switch between the built departments (Sales and Operations) to see the AI agent cluster, fixed n8n automations, owner approval gate, output app, and clickable task cards. Finance, Marketing, and Customer care are clearly listed as next, bringing the finished company to 20 roles (10 AI agents, 10 automations).
  - **Level 2 (Per-Task n8n Canvas):** horizontal left-to-right canvas with sticky-note phase frames (`1. Agent Swarm`, `2. Fixed n8n Checks`, `3. Your Approval & Save`), AI agent sub-node connectors underneath, smooth bezier wires, coral send-back loop on `sales-dana`, zoom/pan/fit controls, minimap, and a right-hand node inspector. Phone screens (`<= 800px`) fall back to a clean vertical flow with zero horizontal overflow.
- **Labels and honesty:** every role says AI agent or Automation, every screen labels sample data, and the built count comes strictly from `RUNS` (never "20 AI agents").
- **Shared state:** approving a task in the canvas, Task Board, or Notifications updates the unread badge, board columns, conversation status, and audit log across the whole dashboard.

## What the page may claim

- "20 roles", never "20 AI agents".
- The number in the heading is counted from the departments on the page: 5 roles with Sales, 9 with Operations, 13 with Finance, 16 with Marketing, 20 with Customer care.
- Until its run is recorded, a department says its steps are placeholders, and a test fails on purpose. The branch is not merged until every department on the page has a real run.
- The company, customers and prices are made up, and the page says so.

## What can be reused

Checked against the case studies and the workflow list in n8n. "Reuse" means copying the approach into a new, smaller workflow. The originals are never edited.

| Role | Start from | Fit |
| --- | --- | --- |
| Content writer, Post scheduler | Larkmoor content repurposing | Good: writing and approval work; the Buffer step is built but was only tested with stand-in answers |
| Review replies | Tarn & Thistle review replies | Good: already drafts, checks and asks the owner |
| Site visit booking | Portfolio appointment booking | Good: the calendar checks can be copied |
| Monthly summary | Wrenfield weekly report | Good: rules do the math, AI writes the words |
| Payment follow-up | TalentBridge invoice reminders | Part: far larger than needed |
| Support replies | Fernhill support agent | Ideas only: it is live and has 88 steps |
| Parts ordering | Order stock check | Ideas only: it is built in Make |
| Crew notes | AI meeting notes | Ideas only: it is built in Zapier |
| Deposit invoice, Expense log, Permit reminders, Feedback summary, Follow-up messages, Warranty reminders | Nothing suitable found | New, small workflows |

Mission Control stays private and separate. Its workflows are not reused.

## Limits

- **Free AI:** 50 requests a day, shared with Mission Control. Asking all ten agents once takes 10. A Sales run takes 4 to 8, and more if an agent has to retry. Departments are therefore recorded on different days, in phase 5.
- **Agents:** six new Hermes agents are needed, set up like the first four, with no tools and only the demo key. That changes the live server, so it needs Ramon's yes in phase 5.
- **Visitors never start an agent.** They replay a recording, so the page costs nothing to run.
- **Outside services:** sample data goes in Google Sheets. Emails and posts stop at a draft. No real invoice, booking with a customer, or purchase is made.

## Build order

Everything is built and tested with pinned, made-up answers first. Free AI is used only in the last phase.

1. **Finish Sales:** Price check becomes its own step and its own box, before the checking agent.
2. **Make the screen reusable:** one data file per department.
3. **Operations**, on its own, together with the first screen. Ramon looks at it before anything else starts.
4. **Finance, Marketing and Customer care at the same time**, one builder each.
5. **Free AI, last:** add the key, create the six new agents, update the sales agent's role on the server so it mentions `replyMustAnswer`, try each department, then record one real run of each.
6. **Publish**, on Ramon's yes only.

Each department in phases 3 and 4 follows the Sales pattern: sample data, small workflows that stay switched off, tests with pinned answers, a review, then its data file. The role files for new agents are written with their department, but the agents are created on the server only in phase 5.

In phase 4 each builder touches only its own data file, workflows, sample data and role files. Shared files (`index.ts`, the component, the tests, this plan) are changed by the lead session, so nobody overwrites anyone else.

### Phase 1: the Sales order

- Sales agent, then Price check. If it fails, the draft goes straight back to the sales agent and the checking agent is not asked. That saves a free AI request.
- If it passes, the checking agent reads the draft. If that fails, it also goes back.
- Two returns at most, counted together. After that it goes to the owner marked "Not resolved after 2 fixes".
- Logged steps: `sales > price` (done), then `price > sales` (rejected, with the five price checks) or `price > checker` (done, with the five checks). If the third draft still fails on price, `price > owner` (waiting), and the approval message says the claims were not checked. Then `checker > sales` (rejected) or `checker > owner` (waiting), each with the claim check.

### Phase 2: one data file per department

`src/content/agent-runs/<department>.json` holds everything the screen needs. `src/content/agent-runs/index.ts` lists the departments on the page, in order.

```ts
type Place = {
  id: string
  name: string
  does: string
  kind: 'source' | 'ai' | 'automation' | 'person' | 'app'
  icon: IconName
}

type AgentRun = {
  slug: string
  department: string
  title: string
  company: string
  draft?: boolean
  ranOn: string
  places: Place[]
  approve: string
  mustSendBack?: boolean
  request: { name: string; message: string }
  steps: HandOff[]
  reply: { subject: string; body: string }
}
```

- **Layout:** at most eight boxes, in the order of `places`. The first four run left to right on the top row, the next four right to left below, so the story reads as one loop. Lines are drawn between every pair of boxes that hand something over in `steps`.
- **Labels:** AI boxes say "AI agent" and automation boxes say "Automation", above what they do.
- **Rules for every run:** it starts at the source and ends in an app; every AI agent and automation takes part; the person approves right before the end; a failed check appears only on a step that was sent back; times never go backwards; only example.com addresses; every step names a known box.
- **Sales only:** `mustSendBack` asks for one draft that was sent back and then handed on again.

### Phase 3: Operations

**Story:** Dana accepts the quote. The crew gets a job sheet, parts and permits are lined up, and a visit is proposed. The owner approves, and the job goes on the schedule.

| Order | Box | Kind | What it does |
| --- | --- | --- | --- |
| 1 | Accepted quote | source | The approved Sales quote and Dana's yes |
| 2 | Crew notes | AI agent | Turns the quote and Dana's words into a job sheet: what to install, what to check on site, open questions |
| 3 | Parts ordering | Automation | Compares the quoted items with a parts list and names what is short and when it arrives |
| 4 | Permit reminders | Automation | Adds the permit tasks the job needs, with due dates worked out from fixed rules |
| 5 | Site visit booking | Automation | Proposes the first free weekday slot after the parts arrive and the permits are due |
| 6 | You | person | Approve the plan for the job |
| 7 | Job schedule | app | Holds the booked job |

- **Nothing is written before approval.** Then one row with the job, parts and permits is added to the job log, in one Google Sheet of sample data.
- **No double bookings.** The visit skips days in the schedule and the job log. The log is read again after approval; if the quote or the day was taken, the run stops and writes nothing.
- **No real calendar.** Ramon's booking workflows check their Google Calendar for free time, so a made-up job there could block a real client.
- **No email to a customer.** The run shows the visit message, but does not save or send it.
- **The AI is checked by code.** The job sheet may only name items from the quote. If it names something else, the run stops with a clear message.

**One change to Ask an Agent:** the caller says which fields the answer must have, instead of the workflow holding a list for each agent. New departments then never edit that shared workflow.

**The first screen** arrives here, as in the picture, with Sales and Operations: "A one-person company with 9 roles".

## What needs Ramon

1. Look at Operations before phase 4 starts, and at the other three when they are built.
2. In phase 5, add the `Hermes demo agents` key in n8n and say yes to the six new agents.
3. Say yes before anything goes live.
4. Answer the approval form in each recorded run.
5. Decide on paid AI only if the free models fail a trial.
