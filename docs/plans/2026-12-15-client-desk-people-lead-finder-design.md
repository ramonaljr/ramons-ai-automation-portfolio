# Client Desk · People Lead Finder — design

Date: 2026-12-15 (approved by Ramon in session; written up 2026-12-20)
Status: design approved, not built

## Goal

Every day, find real decision-makers at small firms in four countries, with LinkedIn profile and work email, at $0, and drop them into **Client Desk → Leads & Pipeline → Leads inbox**, grouped by country.

## Target customer (Ramon's choices)

| | |
|---|---|
| Countries (4 groups) | United States · UK & Ireland · Australia & NZ · Philippines |
| Industries | Professional services · Trades & construction · E-commerce & retail · Real estate |
| Decision-makers | Owner / Founder / CEO · COO / Head of Ops |
| Company size | 11–50 staff |

## Data sources (verified online 2026-12-15)

- **Monid Free People API** (launched 2026-12-15, findpeople.so → monid.ai/lp/free-people-api), powered by Ploid's profile index.
  - Base `https://api.monid.ai`, `Authorization: Bearer monid_live_…` (key from app.monid.ai/access/api-keys).
  - Generic flow: `POST /v1/discover` → `POST /v1/inspect {provider, endpoint}` → `POST /v1/run {provider, endpoint, input}`. Async runs return 202 + `runId`; poll `GET /v1/runs/:runId`.
  - Free endpoints (display paths; exact `provider`/`endpoint` values and input fields to be read with `/v1/inspect` before building):
    - `/free/people/search-by-description` — plain-English people search
    - `/free/linkedin/search` — title, company, location, keywords
    - `/free/linkedin/enrich` — full LinkedIn profile
    - `/free/people/enrich` — work email, marked verified or not
  - Limit: 30 free calls per endpoint per day (up to ~600 people). Past it, free calls stop; failed calls are never charged.
- **TypeSafe Jev** (decision model, via Monid's `typesafe` tool or OpenRouter `typesafe/jev-*`): plain-English criteria, ~$0.042 per 1M input tokens (≈ $0.00004 per filter run). Not free but effectively zero.

## Where it lives

- n8n workflow **"Client Desk · People Lead Finder v1"** on n8n.ramonvallejera.com, file `integrations/n8n/mission-control/people-lead-finder-v1.json`.
- Posts through the existing sink `lead-finder-to-client-desk-v1.json` → `POST /api/client-desk/leads` with the `X-Client-Desk-Key` inbox key.
- Mission Control only sees it through failures (one merged incident) and through the existing lead trigger (below).

## Flow

```
Schedule: daily 09:00 Asia/Manila
 → Load state (n8n data table): calls used today per endpoint, date
 → For each country group (US, UK & IE, AU & NZ, PH):
     Monid people search: "Owner, founder, CEO, COO or head of operations at an
       11–50 person professional services, trades/construction, e-commerce/retail
       or real estate company in <country>"
 → Drop people already in cd_leads (lead_key = linkedin:<slug>)
 → Jev filter: "real owner/ops decision-maker at an 11–50 person firm in these
     industries, likely to buy operations automation?" → keep/drop + reason
 → Kept people only: LinkedIn enrich + work email enrich
     (stop each endpoint at 28 calls/day; ~7 kept leads per country)
 → Normalise → sink → Client Desk Leads (country set)
 → Save state; one summary line per run
```

Jev filters *before* enrichment so the scarce email calls are spent only on people we keep.

## Lead record

| cd_leads field | Value |
|---|---|
| `lead_key` | `linkedin:<profile slug>` (repeat = ignored, so retries and re-finds are safe) |
| `name`, `company`, `email` | from Monid |
| `country` (new) | `US` · `UK_IE` · `AU_NZ` · `PH` |
| `source` | `Monid · Jev` |
| `channel` | `linkedin` |
| `note` | title · staff count · industry · LinkedIn URL · email verified yes/no · Jev reason (≤ 2000 chars) |

## Dashboard change (approved: "Yes, add it")

- Migration: `cd_leads.country text null check (country in ('US','UK_IE','AU_NZ','PH'))` + index `(owner, country)`.
- `client_desk_snapshot` returns `country`; `/api/client-desk/leads` and `lead_add` / `lead_edit` accept it; sink passes it through.
- Leads inbox: filter chips `All · US n · UK & IE n · AU & NZ n · PH n` and a Country column. Manual leads may leave country empty (shown under All only).

## Errors

- Monid call fails → retry once, then skip that country for the day.
- 402/503 or free limit reached → stop enrichment for the day, keep what was found.
- Whole run fails → existing n8n-error-to-incident flow; repeat failures of the same workflow merge into one incident (audit 2026-12-13, P1.2).

## Hermes load (open point for build)

`cd_leads` insert trigger `mc_inbox_cd_lead` turns every non-sample lead into a `lead.received` item in `mc_inbox`, which queues a Hermes outreach draft. ~28 leads/day ⇒ ~28 drafts/day on the openrouter/free mc-* profiles. Check the always-on batching timers during build; if they don't batch, cap or batch before switching the schedule on.

## Retiring the old finder

`PiP3LN9SMw9KixWu` (Client Lead Finder, OpenStreetMap; failing daily since 2026-12-11) is deactivated, not deleted, after the new workflow passes its test run.

## Testing

1. Ramon adds the Monid key as an n8n Header Auth credential (never in chat).
2. `/v1/inspect` each free endpoint; pin provider/endpoint/input fields in the workflow.
3. Manual run: one country, limit 3 → leads visible in the Leads inbox with the right country chip.
4. DB test for the migration in the local Postgres suite; UI checked in the browser.
5. Turn the schedule on; check the first two daily runs and the free-call counter.

## Ramon's steps

- Create a free Monid account, make an API key, add it in n8n as Header Auth (`Authorization: Bearer …`).
- Approve deactivating the old OpenStreetMap finder after the test.
