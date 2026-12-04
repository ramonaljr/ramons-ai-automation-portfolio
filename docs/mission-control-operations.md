# Operating Mission Control

The portfolio dashboard uses Supabase for missions, assignments, evidence, decisions, schedules and receipts. The Hermes worker executes assignments using profile-scoped Runs endpoints. The native Hermes Kanban board has a separate read-only bridge. A displayed board card is not proof of an agent run. The Activity view reports the worker heartbeat separately.

## Deploy the control plane

1. Apply the existing client desk schema and the ordered Mission Control migrations in `supabase/migrations` to the matching Supabase project. For restored environments, preserve the owner UUID and engagement IDs. Set the server's `IDEA_OWNER_ID` to that owner and configure the same Supabase project in the browser and server.
2. Follow the [Hermes worker and private bridge setup](../integrations/hermes/mission-control/README.md). Connect the starter profiles or enable the extended roster when their model credentials and intended work are ready. An owner can manage manual assignments while a worker is unavailable.
3. Import [the portable v3 n8n workflow](../integrations/n8n/mission-control/kickoff-v3.json) into the private n8n workspace. Set the allowed numeric list in **Validate action** and set the **Consume approved payload** callback URL to the deployed owner's Mission Control. Bind the webhook Header Auth credential for the existing server-side portfolio key and the ClickUp credential on each ClickUp HTTP node. Keep payload retention disabled. The import is inactive by default.
4. Populate the existing control-key digest in Supabase and configure the matching secret in the server environment. Set `MISSION_CONTROL_CLICKUP_LIST_ID` to the same list. Enable the v3 workflow and `MISSION_CONTROL_MISSION_ACTIONS_ENABLED` for the intended environment. This flag is independent of the older fixed sample and its v2 flag.
5. In Activity, enable automatic kickoff proposals for the chosen list and set the desired schedules. Ingestion routes and scope-bound credentials are described in the [business event section](plans/2026-12-04-mission-control.md). Hosted CRM, billing and service systems need an authorized upstream connector to send actual events. The app does not subscribe to accounts implicitly.
6. Test two fictional deals in a dedicated test list first. Accept the evidence for one. Leave required evidence missing from the other. Verify only the authorized proposal reaches the correct list and the resulting receipt returns to the correct mission.

## Owner decisions and continuity

Use a named workflow for recurring operations or a custom mission for a new objective. Provide source context and a definition of done. Nash can propose an internal assignment plan for owner review. Downstream work becomes ready when the required handoffs are accepted. The Company Map library stores approved procedures and artifacts with engagement scope and revision history.

A verified ClickUp receipt means the exact task, its description, and native checklist items were read back from the approved list. Client acceptance, billing, and delivery completion have their own evidence and handoffs. When a webhook times out, use **Verify existing task**. A verified refusal or an expired authorization which was never consumed can be replaced. If a native checklist is partially created, review and complete the original task in ClickUp and reconcile its receipt. If creation might still have happened, keep the original action under review and inspect the n8n execution and ClickUp record before any further write. Each approval revision retains its payload.

The worker coalesces missed scheduled intervals into one current mission per schedule. Owner Brief shows in-app exceptions and can show optional browser alerts while open. Schedules continue without an open dashboard when the worker is running. Only reported costs appear in performance totals. Missing cost receipts are shown separately.

## Backup and recovery

Back up the Supabase project, including Auth, the Mission Control tables, the Client Desk engagements and the separately managed storage objects. Preserve the Hermes volume and the versioned n8n workflow separately. Keep deployment secrets in the existing secret manager. Keep backups containing client evidence private.

Restore a backup into an isolated project with dispatch disabled. Verify owner identity, engagement links, assignments, audit history, outstanding claims, model configuration, and external receipts. Reconcile in-flight external actions against their original destination before resuming a restored worker. A database backup predating an external write can contain a pending action that already created a task. Use the original operation marker and the durable downstream record to resolve it.

With local PostgreSQL tools installed, `bash integrations/hermes/mission-control/test-database.sh` creates an isolated cluster, applies the schema, runs the workflow regressions, and restores a fixture backup into a second database. It does not use the configured application database.
