# Accounting Firm Multi-AI Agentic Workflow Plan

**Status:** Phases 1 to 4 built, verified, and live on `main` (`ramonvallejera.com` and `Raijuu`) with 6 crisp `1600x1000` WebP preview screenshots wired on `/#work-agents`. Phase 5 live infrastructure is provisioned and verified (`10/10` `mc-demo-acct-*` Hermes profiles HTTP 200, 5 demo Google Sheets created and seeded, Drive workpapers folder created, QBO Sandbox verified live read-only, 5 live n8n workflows imported with `active: false` and 0 `httpRequest` nodes). Live free-AI trials are deferred for later; all 5 run files keep `draft: true` until real runs are recorded.

**Goal:** Build a second, completely separate public portfolio demo for a Philippine accounting firm (**Alder & Finch Accounting**) with **20 roles**: **10 AI agents** (Hermes) and **10 fixed-rule automations** (n8n), where the Managing Partner approves every client output, tax filing summary, and Financial Statements (FS) pack.

**Separation from Brightfold Solar:** Brightfold Solar remains 100% solar-specific on `/agent-demo`. Alder & Finch Accounting lives on its own standalone full-screen route `/accounting-demo` with **no switcher inside `/agent-demo`**. Both demos are showcased separately under "Multi-AI Agentic Workflow System" on `ramonvallejera.com` and `Raijuu`.

---

## Locked-In Decisions

| Decision | Choice |
| --- | --- |
| Route | Standalone full-screen route `/accounting-demo` only (no switcher inside `/agent-demo`) |
| Jurisdiction & standards | Philippines: PFRS / PFRS for SMEs, Philippine Peso (`₱`), BIR compliance (`2550Q`, `0619-E`, `1601-EQ` + `QAP`, `2307`, `1702Q`, `1702-RT`, `RR 10-2002` EAR cap), and Audited FS for BIR/SEC |
| Sample firm | **Alder & Finch Accounting** (Makati, Metro Manila; sample data clearly labeled) |
| Linked client | **Harbourline Roasters Inc.** (domestic MSME VAT-registered corporation, sample TIN `009-482-115-000`, contact Marco Santos, `marco@example.com`) |
| QuickBooks Online | Dedicated QuickBooks Online App Nodes (`n8n-nodes-base.quickbooks`) for sandbox reads (`Get Many`, `Get Report`), plus Google Sheets workpapers and Gmail drafts |
| AI runtime | Hermes demo agents via shared `Agent Team Demo - Ask an Agent` (`aBZjR0lVzNn8UeOP`) on `openrouter/free` |
| Dedicated App Nodes rule | Zero `httpRequest` nodes in all 5 department workflows. Every connected service with a built-in n8n node uses its dedicated App Node. Only `Ask an Agent` uses HTTP Request because n8n has no Hermes App Node |

---

## Jurisdiction & Tax Rules (Philippines)

All accounting math, tie-outs, tax rates, deductibility limits, and filing deadlines run in deterministic n8n JavaScript code. AI agents never calculate totals, VAT, EWT, or RCIT/MCIT.

- **Accounting standards:** PFRS and PFRS for SMEs, reported in Philippine Peso (`₱`), prepared for Audited Financial Statements (BIR and SEC submission).
- **VAT (EOPT Act, RA 11976 & TRAIN):** `BIR Form 2550Q` quarterly 12% VAT return. Under EOPT, input and output VAT tie to valid **VAT Sales Invoices** (non-VAT receipts earn zero input VAT credit).
- **Expanded Withholding Tax (EWT):** `BIR Form 0619-E` monthly remittance, `BIR Form 1601-EQ` + Quarterly Alphalist of Payees (`QAP`) quarterly return, and `BIR Form 2307` creditable withholding tax certificates.
- **Corporate Income Tax (CREATE Act, RA 11534):** `BIR Form 1702Q` quarterly and `BIR Form 1702-RT` annual returns, comparing MSME RCIT (`20%` on taxable income when net taxable income is at most `₱5,000,000` and total assets excluding land do not exceed `₱100,000,000`) against `2%` MCIT where applicable.
- **EAR Representation Cap (`RR 10-2002`):** Entertainment, amusement, and recreation expenses are capped at `0.50%` of net sales for sellers of goods (`1.00%` of net revenue for sellers of services). Any excess is disallowed in the tax reconciliation.

---

## The 20 Roles (10 AI Agents, 10 Fixed Automations)

One made-up client (**Harbourline Roasters Inc.**) flows through all 5 departments: engagement onboarding, monthly bookkeeping, Financial Statements close, quarterly BIR taxation compliance, and advisory support.

| Department | Workflow Story | AI Agents (10) | Fixed n8n Automations (10) | Dedicated n8n App Nodes |
| --- | --- | --- | --- | --- |
| **1. Client Onboarding** (4 roles) | Engagement request to approved proposal | Engagement planner, Proposal writer | Fee & VAT check, Conflict & KYC check | Form Trigger, Google Sheets, HubSpot, Slack, Gmail |
| **2. Bookkeeping & AP/AR** (4 roles) | Monthly bills & receipts to close log | Coding & receipt notes | Duplicate bill check, EOPT VAT & ATC check, QBO ledger sync | QuickBooks Online, Google Drive, Google Sheets, Slack |
| **3. Financial Statements (FS)** (4 roles) | Trial balance to approved FS pack | FS executive commentary | Trial balance tie-out (`DR = CR`), BS & variance check (`A = L + E`, `> 15%`), PFRS FS pack builder | QuickBooks Online (`Get Report`), Google Sheets, Google Drive, Slack, Gmail |
| **4. Taxation & BIR Compliance** (5 roles, hero) | Period close to approved tax pack | Tax planner, Tax research, Tax memo writer, Tax claim checker | BIR tax & EAR rule check | QuickBooks Online, Google Sheets, ClickUp / Airtable, Slack, Gmail |
| **5. Advisory & Client Care** (3 roles) | Client tax/FS question to approved answer | Advisory reply drafter, Client query summary | Filing & review scheduler | Google Sheets, Google Calendar, Slack, Gmail |

Role count check:

- Client Onboarding: 2 AI, 2 Automation (4)
- Bookkeeping & AP/AR: 1 AI, 3 Automation (4)
- Financial Statements (FS): 1 AI, 3 Automation (4)
- Taxation & BIR Compliance: 4 AI, 1 Automation (5)
- Advisory & Client Care: 2 AI, 1 Automation (3)
- **Total: 10 AI agents, 10 automations (20 roles)**

### Hero Send-Back Workflow: Taxation & BIR Compliance (`mustSendBack: true`)

Harbourline Roasters Inc. submits a natural quarterly tax question: asking to deduct `₱85,000` in meals and entertainment at 100% and claim `12%` input VAT on non-VAT receipts alongside its Q3 sales (`₱3,200,000` net sales of goods).

The deterministic **BIR tax & EAR rule check** automation enforces:

1. **EAR cap (`RR 10-2002`):** `0.50% × ₱3,200,000 = ₱16,000` maximum deductible EAR. `₱69,000` is disallowed for RCIT computation.
2. **EOPT VAT rule (`RA 11976`):** Non-VAT receipts (`₱40,000`) yield `₱0` valid input VAT credit, catching `₱4,800` of disallowed input VAT.
3. **EWT & ATC mapping:** Verifies ATC codes and `2307` certificate support.

No mistake is planted in any AI prompt. If a real run flags a mismatch or ungrounded claim, the workflow sends it back up to 2 times before escalating to the Managing Partner in Slack.

---

## Dedicated n8n App Nodes & Safety Rules

- **Dedicated App Nodes used across the 5 department workflows:**
  - `n8n-nodes-base.quickbooks` (bills, vendors, invoices, payments, purchases, `Get Report`)
  - `n8n-nodes-base.googleSheets` (workpaper schedules, trial balance tie-out sheets, audit logs)
  - `n8n-nodes-base.googleDrive` (client document vaults and FS pack folders)
  - `n8n-nodes-base.gmail` (drafts only, never auto-sent)
  - `n8n-nodes-base.slack` (Partner approval gate via `sendAndWait`)
  - `n8n-nodes-base.hubspot` (client onboarding pipeline)
  - `n8n-nodes-base.clickUp` / `n8n-nodes-base.airtable` (BIR filing calendar & task tracking)
  - `n8n-nodes-base.googleCalendar` (advisory review call scheduling)
  - `n8n-nodes-base.formTrigger` and `n8n-nodes-base.executeWorkflow`
- **No built-in n8n node:**
  - `Hermes Agent`: stays inside shared `Agent Team Demo - Ask an Agent` (`aBZjR0lVzNn8UeOP`) using HTTP Request.
  - `Bill.com`: no built-in n8n App Node. Listed as an optional AP add-on on the Integrations page; live demo workflows read bills from QuickBooks Online directly.
- **QuickBooks Online safety:** Before Phase 5, verify whether the connected `QuickBooks Online account` credential in n8n points to a **QBO Sandbox** or a live company. Keep all demo QBO nodes **read-only** (`Get Many`, `Get Report`). Writes go only to demo Google Sheets workpaper logs and Gmail drafts after Partner Slack approval.

---

## Hermes AI Profiles (Created Only in Phase 5)

Ten new tool-free Hermes profiles on `openrouter/free`, using `api_server: []`, `plugins.enabled: []`, permissions `600`, owner `10000:10000`, and zero gateway restarts:

- `mc-demo-acct-lead` (Engagement planner)
- `mc-demo-acct-proposal` (Proposal writer)
- `mc-demo-acct-bookkeeper` (Coding & receipt notes)
- `mc-demo-acct-fs-writer` (FS executive commentary)
- `mc-demo-acct-tax-lead` (Tax planner)
- `mc-demo-acct-tax-research` (Tax research)
- `mc-demo-acct-tax-memo` (Tax memo writer)
- `mc-demo-acct-tax-checker` (Tax claim checker)
- `mc-demo-acct-advisory` (Advisory reply drafter)
- `mc-demo-acct-feedback` (Client query summary)

The existing `Ask an Agent` workflow (`aBZjR0lVzNn8UeOP`) accepts `agent` and `expects` dynamically, so no changes to `Ask an Agent` are required. Never touch `default`, `nash`, or any Brightfold Solar profile.

---

## Code Architecture

1. **Dataset parameterization (`src/components/agent-dashboard/`):**
   - Extract a clean `DashboardDataset` configuration object so both standalone routes reuse the Tokari shell, 14 views, Department Swarm, and n8n Task Canvas with zero duplicated UI logic and zero cross-contamination.
   - Brightfold Solar (`/agent-demo`): `storageKey = "bfs-demo-v2"`, existing data untouched.
   - Alder & Finch Accounting (`/accounting-demo`): `storageKey = "afa-demo-v1"`, 100% Philippine accounting, FS, and BIR taxation data.
2. **Standalone route:**
   - `src/app/accounting-demo/page.tsx` with its own SEO metadata and JSON-LD, outside `(landing)`.
3. **Run data files:**
   - `src/content/accounting-runs/{onboarding,bookkeeping,financial-statements,taxation,advisory}.json`
   - `src/content/accounting-runs/index.ts`
   - Validated by the same `runProblems()` rules in `src/lib/agent-run.ts`.
4. **Deterministic rule modules & tests:**
   - `integrations/n8n/accounting-onboarding/`
   - `integrations/n8n/accounting-bookkeeping/`
   - `integrations/n8n/accounting-fs/`
   - `integrations/n8n/accounting-taxation/`
   - `integrations/n8n/accounting-advisory/`
   - Each folder contains `sample-data.json`, pure `.mjs` rule module, `.test.mjs` unit test suite, and sanitized workflow JSON with zero real IDs or secrets.
5. **Hermes role files:**
   - `integrations/hermes/accounting/roles/*.md` (10 files, zero write tools, plain JSON output, no em dashes).

---

## 5-Phase Build Order

1. **Phase 1: Multi-industry refactor & route skeleton**
   - Parameterize `src/components/agent-dashboard/` via `DashboardDataset`.
   - Keep `/agent-demo` identical and verify all 133 existing tests pass before adding accounting content.
   - Create `src/app/accounting-demo/page.tsx`.
2. **Phase 2: Deterministic Philippine accounting, FS, and BIR rule modules + tests**
   - Build and unit-test all 5 rule engines (`fee-vat-conflict`, `duplicate-bill-eopt-atc`, `trial-balance-bs-variance`, `bir-ear-vat-ewt-rcit`, `filing-calendar`).
3. **Phase 3: 5 sanitized n8n workflows + 10 Hermes role files + sample data**
   - Dedicated n8n App Nodes everywhere; zero `httpRequest` nodes in department workflows.
   - Run all unit tests with pinned sample answers.
4. **Phase 4: Full 14-page `/accounting-demo` dashboard + showcases**
   - Populate all 14 views with 100% Alder & Finch Accounting data (PFRS, BIR forms, `₱` amounts, QBO/Drive/Sheets/Gmail/Slack/ClickUp/HubSpot/Calendar integrations).
   - Add `/accounting-demo` showcase cards under "Multi-AI Agentic Workflow System" on `ramonvallejera.com` and `Raijuu` (using a temp worktree off `origin/main` for Raijuu).
   - Verify `pnpm test:demos`, `pnpm check-types`, `pnpm lint`, `pnpm secret-scan`, and `pnpm build`.
5. **Phase 5: Live trials & recording (separate days, with Ramon's explicit yes)**
   - Confirm whether QBO credential is a Sandbox.
   - Provision the 10 `mc-demo-acct-*` profiles on Hermes without restarting the gateway.
   - Create demo Google Sheets workbooks and import the 5 workflows (`active: false`).
   - Run live trials within the **20 free AI requests/day** budget, record approved runs, remove `draft: true`, merge, and push.

---

## Guardrails

- Always say **"20 roles"** (10 AI agents, 10 automations), never **"20 AI agents"**.
- Clearly label sample firms, sample TINs, and sample client data. Never claim live agents for visitors.
- Zero em dashes in visible UI text, role files, or docs.
- Never plant a mistake in any AI prompt to force a send-back.
- Never commit real Google Sheet IDs, Slack channel IDs, QBO realm IDs, TINs of real people, or credentials to git.
- Keep Brightfold Solar (`/agent-demo`) 100% solar-specific with no accounting data and no switcher.
- Keep Raijuu's active local branch (`feat/automation-problem-solution`) untouched; always edit Raijuu via a temporary worktree off `origin/main`.
