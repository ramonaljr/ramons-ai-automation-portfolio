# One-person company with 20 roles: plan for approval

**Status:** waiting for Ramon's approval, 25 December 2026. Nothing beyond Sales is built until then.

**Goal:** Grow the agent team demo into a sample solar company run by one person. Ten roles are AI agents, ten are plain n8n automations, and the owner approves anything that goes out.

**Builds on:** [the agent team demo plan](2026-12-25-agent-team-demo.md). That work becomes the Sales department and carries on.

![The first screen: the owner and five departments](2026-12-25-one-person-company-preview.png)

The picture shows the finished company. Until every department has a recorded run, the page shows fewer.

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

- **First screen:** the owner and five departments, nothing else. No charts, sidebars or activity feeds, because Mission Control felt overwhelming.
- **Open a department:** it shows the step-by-step screen already built for Sales, with that department's roles and its own recorded run. "All departments" goes back.
- **Labels:** every role says AI or Automation.
- **While only Sales is ready:** the page opens straight on Sales, as it does now. The first screen appears once a second department has a recorded run.

## What the page may claim

- "20 roles", never "20 AI agents".
- The number in the heading is counted from recorded runs, so it cannot get ahead of the work: 5 roles after Sales, 9 after Operations, 13 after Finance, 16 after Marketing, 20 after Customer care.
- Departments without a recorded run are not shown.
- The company, customers and prices are made up, and the page says so.

## What can be reused

Checked against the case studies and the workflow list in n8n. "Reuse" means copying the approach into a new, smaller workflow. The originals are never edited.

| Role | Start from | Fit |
| --- | --- | --- |
| Content writer, Post scheduler | Larkmoor content repurposing | Good: approved drafts already go to Buffer |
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

- **Free AI:** 50 requests a day, shared with Mission Control. Asking all ten agents once takes 10. A Sales run takes 4 to 8, and more if an agent has to retry. Departments are therefore recorded on different days.
- **Agents:** six new Hermes agents are needed, set up like the first four, with no tools and only the demo key. That changes the live server, so each batch needs Ramon's yes.
- **Visitors never start an agent.** They replay a recording, so the page costs nothing to run.
- **Outside services:** sample data goes in Google Sheets. Emails and posts stop at a draft. No real invoice, booking with a customer, or purchase is made.

## Build order

Each department ends with a real run and Ramon's OK before the next one starts.

1. **Finish Sales.**
   - Show Price check as its own box labelled Automation, and label the four agents AI.
   - Run Price check before the checking agent. A wrong price then goes straight back to the sales agent without using a request from the free limit.
   - Do both before the real run is recorded, because they change its steps.
2. **Make the screen reusable.** Move each department's roles, boxes and lines out of the component and into its run file. Keep the general rules in `runProblems` (real run, times in order, approval before anything goes out, no real emails) and move the Sales rules, such as "one draft was sent back", into Sales.
3. **Operations.** One new agent and three automations. Add the first screen with two departments.
4. **Finance.** One new agent and three automations.
5. **Marketing.** Two new agents and one automation.
6. **Customer care.** Two new agents and two automations.

Every department follows the Sales pattern: sample data, small tested workflows that are switched off, a review, a trial with free AI, one recorded run, then the page.

## What needs Ramon

1. Approve or change this plan, including the role list.
2. Add the `Hermes demo agents` key in n8n. Sales cannot run without it.
3. Say yes before each batch of new agents, and before anything goes live.
4. Answer the approval form in each recorded run.
5. Decide on paid AI only if the free models fail a trial.
