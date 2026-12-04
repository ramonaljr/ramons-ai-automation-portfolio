# Private Mission Control implementation plan

Mission Control is the private operating dashboard for Ramon AI Automation. Ramon uses it to direct the AI team, see agent handoffs, and approve work. The public portfolio can show a sanitized replay. A future commercial platform has its own deployment, customer identities, billing, and tenant data.

## Sign-in and dashboard chooser

The existing sign-in sends both new and returning sessions to `/dashboard`. Change the default destination to `/dashboards`, which offers two choices.

| Choice | Route | Purpose |
| --- | --- | --- |
| Existing dashboard | `/dashboard` | The current client desk, Ideas, and existing tools |
| Mission Control | `/dashboards/mission-control` | The private AI organization and its business operations |

Reuse the existing Supabase sign-in session. Require authentication at the chooser and both dashboard entry points. Validate the Mission Control owner on its server APIs and live event stream. Preserve existing direct links to `/dashboard`. Each dashboard provides a **Switch dashboard** link back to the chooser. The client desk already loads the portfolio's `/dashboard/config.js` adapter, which can add the shared link without regenerating the standalone bundle.

## Organization and first workflows

Nash is Chief of Staff and assigns work. Miku is Executive Business Partner and prepares Ramon's brief, surfaces exceptions, and presents decisions. Ramon sets priorities and approves consequential actions.

| Profile | First responsibility | Initial app scope |
| --- | --- | --- |
| Nash | Route missions and coordinate handoffs | Mission Control and approved n8n tools |
| Miku | Summarize active work and decisions | Mission Control and approved evidence |
| Sales & Revenue Ops | Confirm deal scope and unresolved commitments | Sample deal records, then an approved CRM connection |
| Delivery & Client Operations | Prepare and verify the kickoff checklist | Sample inputs and a kickoff task in the approved internal ClickUp List |
| Finance & Back Office | Flag billing milestones and missing evidence | Sample scope and billing records |

Inspect existing Hermes profiles and reuse Nash or Miku if they exist. Give every active profile a defined trigger, allowed tools, expected output, and escalation rule. Show Marketing, Client Success, and Engineering & Data on the Company Map with their actual readiness. Activate them when they have defined recurring work.

The first mission takes a sample deal from scope review to a verified kickoff task. The workflow constructs the checklist itself. Use a `Kickoffs` List in a private ClickUp Space for the first release. Keep agent assignments and handoffs on the Hermes board. The three recurring workflows to introduce are lead review, client kickoff, and Miku's founder briefing. Add real CRM, email, calendar, and accounting connections as each workflow needs them.

## Mission Control views

| View | What Ramon can see and do |
| --- | --- |
| Owner Brief | Review current priorities, blocked work, and decisions with evidence and a next owner |
| Company Map | Open a department, inspect its agents, and follow a cross-department handoff |
| Missions | See the mission objective, status, assigned team, evidence, and verified outcome |
| Agent Board | See Hermes Kanban tasks by status or assignee, including linked dependencies, blockers, and review requests |
| Mission Timeline | Follow durable task handoffs alongside temporary subagent events, approval decisions, and n8n results |
| Task Detail | Inspect the assignment, authorized comments, evidence, output, and next owner |
| Approvals | Review the exact action and destination, approve, reject, or submit a revised payload for approval |
| Activity | See runtime health, workflow receipts, recurring schedules when configured, and available usage data |

## Hermes Kanban and the mission timeline

Use a dedicated Hermes Kanban board for durable work such as department assignments, dependencies, and revisions. Keep Hermes authoritative for its board. Mission Control reads the board through a server-side adapter and presents an owner-scoped view. Start with a read-only board and route privileged mission controls through the control plane. Prefer board snapshots with events where supported. Reconcile snapshots on reconnect and show when Hermes data is stale. [Hermes Kanban documentation](https://hermes-agent.nousresearch.com/docs/user-guide/features/kanban)

Normalize supported Hermes run and temporary subagent events into the same mission timeline. Correlate mission, Hermes board task, delegation, runtime attempt, action, and n8n execution IDs where available. A temporary delegation can appear on the timeline without creating a durable card. Display observable progress, approved output, and safe evidence. Show missing telemetry explicitly. [Hermes run event documentation](https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server#runs-api-streaming-friendly-alternative)

Hermes and n8n remain on the server side. Hermes discovers and runs allowlisted reads through the policy-controlled n8n MCP connection. n8n sends business events and execution receipts to the control plane. The control plane owns approvals and dispatches each authorized external write through one path. An ambiguous external result stays in reconciliation until verified. Client evidence and credentials stay scoped to the engagement.

## Implementation order and acceptance

1. Implement the shared sign-in chooser and private Mission Control shell. Verify direct access, sign-out, return navigation, and preserved access to Ideas.
2. Verify the installed Hermes and n8n versions and runtime access. Configure or reuse the five starter profiles. Wire a dedicated board and a normalized event feed. Show genuine connection status and clearly label sample data.
3. Run the sample kickoff. Demonstrate a Nash-to-Delivery assignment, a temporary delegation event, and an exception surfaced by Miku. Require approval before n8n creates a task and checklist in the configured ClickUp List. Verify the List, task ID, and checklist before marking the mission complete.
4. Exercise a duplicate event, a denied approval, stale or disconnected Hermes telemetry, and an uncertain external response. Confirm that a replay cannot create a second kickoff task.
5. When the sandbox passes, connect the internal lead review and scheduled founder brief. Confirm applicable n8n terms and engagement access controls before using live client data.

The private release is usable when Ramon can sign in, choose either dashboard, open Mission Control, and follow one mission from Nash's assignment to a verified result. The commercial product remains a separate workstream.

## Workflow exports and connection settings

Save private exports under `workflows/n8n/Mission Control - Private` in the local workspace. Hosted workflows live under **Personal → Mission Control - Private**. Deployment-specific exports and credentials stay outside the public repository. The unpublished kickoff preparation workflow passed a manual sandbox run with two fictional deals.

Set `MISSION_CONTROL_MODE=sample` for an explicit replay. To read the dedicated live board, clear the sample override and configure the server-only Hermes bridge URL, token, and board slug described in `.env.example`. The bridge must authenticate requests and expose only the required read routes. Hermes keeps the native Kanban REST surface on a private interface. The owner check uses `IDEA_OWNER_ID` and the existing Supabase project. Verify the connection before enabling any workflow that changes records.

## Deployment and provisioning status

The chooser, private interface, and owner-gated overview are deployed on the portfolio. The initial deployment used a clean snapshot of the committed site plus the Mission Control changes. The production routes and the overview's signed-out `401` were verified.

Hermes is provisioned on this Mac in the dedicated Docker volume `ramon-mission-control-hermes`. It contains Nash, Miku, Sales & Revenue Ops, Delivery & Client Operations, Finance & Back Office, and the `ramon-mission-control` board. Each profile has its role instructions. The [bootstrap](../../integrations/hermes/mission-control/bootstrap.sh) can recreate this organization on its eventual host. Agent runs still require model authentication. The production dashboard still needs a private authenticated route to the Hermes host.

The n8n sandbox uses fictional inputs and targets the private `Client Delivery / Kickoffs` List. An owner approval claims the fixed sample once in Supabase. Version 2 of the workflow consumes that claim through the control plane before it can write. n8n checks for an existing marker and reads the task back to verify its List, identity, and checklist. An uncertain result can be checked again from the inbox with a read-only operation.

Deploy the approval migrations and populate the private control-key table with the SHA-256 digest of the random hex `MISSION_CONTROL_KICKOFF_CONTROL_KEY`. Configure that raw key in the application secret store, and set `MISSION_CONTROL_CLICKUP_LIST_ID` to the same List used by the private workflow. Enable the v2 webhook, verify that it rejects an unapproved claim, and retire the v1 webhook. The feature flag is `MISSION_CONTROL_CLICKUP_KICKOFF_ENABLED`.

## Business-event intake

Send normalized business facts to `POST /api/mission-control/events` from an authenticated integration such as a private n8n workflow. Apply migration `20261205000600_mission_control_event_intake.sql` and set the existing `IDEA_OWNER_ID` for the application. Provision a separate random 32-byte key, encoded as 64 lowercase hex characters, for each integration scope. Keep the raw key in the integration's secret store and send it as `Authorization: Bearer <key>`. Store only the SHA-256 digest of the hex text in `public.mc_event_credentials.key_digest`. Set the row's `owner` to the existing Supabase account UUID and `source` to `crm`, `clickup`, `service`, or `incident`. Set `engagement_id` to an engagement owned by that account. Leave it empty only for unlinked leads and internal incidents. To rotate a key, provision a replacement with the same scope and set `revoked_at` on the old row after the integration switches.

| Event type | Mission template |
| --- | --- |
| `crm.lead_received` | Lead review |
| `crm.deal_won` | Client kickoff |
| `crm.proposal_requested` | Proposal review |
| `crm.scope_changed` | Scope change |
| `crm.renewal_due` | Renewal review |
| `clickup.milestone_completed` | Milestone billing |
| `service.issue_opened` | Client issue |
| `incident.workflow_failed` | Automation recovery |

```json
{
  "type": "crm.deal_won",
  "eventId": "crm/acme:deal-won-001",
  "occurredAt": "2026-12-05T05:00:00+08:00",
  "summary": "The signed agreement is ready for scope and billing review.",
  "references": ["crm/deal-001", "contract/signed-001"]
}
```

Use a stable, provider-namespaced event ID and between one and five record references. Send a single-line summary of the reported facts. Keep raw records and credentials in the source system. Mission Control derives the account, source, engagement, and mission workflow from the credential and event type. A new event returns `201` with `eventId`, `missionId`, and `duplicate: false`. The same event and facts in the same scope return `200` with the same IDs and `duplicate: true`. A retry with conflicting facts returns `409`. Intake starts internal review and records its source in the mission timeline. ClickUp creation still requires the accepted prerequisite handoffs and a separate owner approval.
