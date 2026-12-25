# Kalinaw Dental & Aesthetics Multi-AI Agentic Workflow Plan

**Status:** Initial build on branch `clinic-demo`. All 5 run files stay marked `draft: true` until live trials are run and approved. All 5 department workflows ship inactive (`active: false`) with zero `httpRequest` nodes and placeholder IDs only.

**Goal:** Build a standalone public portfolio demo for a Philippine dental and aesthetics clinic (**Kalinaw Dental & Aesthetics**, BGC, Taguig, Metro Manila) with **20 roles**: **10 AI agents** (Hermes) and **10 fixed-rule automations** (n8n), where Medical Director **Dr. Bianca Santos** reviews and approves every patient reply, booking, billing statement, aftercare guide, and supplier purchase order.

**Standalone Route:** Kalinaw Dental & Aesthetics lives on its own full-screen route `/clinic-demo` with **no cross-demo switcher** inside the dashboard. All firm names, patient profiles, IDs, Maxicare LOAs, lots, and amounts are clearly labeled fictional sample data.

---

## Locked-In Decisions

| Decision | Choice |
| --- | --- |
| Route | Standalone full-screen route `/clinic-demo` (`storageKey`: `kdc-demo-v1`, `themeClass`: `clinic-theme`) |
| Clinic | **Kalinaw Dental & Aesthetics** (BGC, Taguig, Metro Manila), Medical Director: **Dr. Bianca Santos** |
| Sample patient | **Camille Reyes** (`camille@example.com`, ID `KDC-2026-0418`, Maxicare `MAX-DEMO-88421`, `LOA-MAX-2026-0914`) |
| Privacy & compliance | Philippine Data Privacy Act of 2012 (**RA 10173**), explicit patient consent tracking, zero automated diagnoses or prescriptions |
| Currency & fees | Philippine Peso (`₱`): consult + panoramic X-ray (OPG) `₱1,500` (VAT-exempt), surgical extraction estimate `₱12,000` (pending exam), porcelain veneer `₱18,500/tooth` (+12% VAT on aesthetic services) |
| Connected tools | WhatsApp, Google Calendar, Google Sheets, Airtable, QuickBooks Online, Gmail, Slack |
| AI runtime | Hermes demo agents via shared `Ask an Agent` workflow (`ASK_AN_AGENT_WORKFLOW_ID`) |
| Dedicated App Nodes rule | Zero `httpRequest` nodes in all department workflows. Every service with a built-in n8n node uses its dedicated App Node. |

---

## Clinical Safety, Privacy, & Scheduling Rules

All clinical guardrails, fee accuracy checks, sterilization turnover buffers, VAT/HMO calculations, recall dates, and expiry checks run in deterministic n8n JavaScript code. AI agents never diagnose conditions, prescribe medication or dosages, guarantee permanent outcomes, or compute patient totals.

- **Clinical guardrails (intake):** Blocks diagnoses (for example `impacted pericoronitis`, `you have an infection`), medication dosages (for example `500mg amoxicillin`), permanent guarantees (for example `guaranteed permanent`), and fee mismatches against the official schedule (`₱1,500` consult + OPG, `₱12,000` surgical extraction estimate pending exam, `₱18,500/tooth` porcelain veneer). Safe disclaimers such as "only a dentist can evaluate" and "cannot prescribe medication" pass cleanly.
- **Privacy (RA 10173):** Requires consent acknowledgment before scheduling or sending detailed treatment messages, and strips raw sensitive notes from Slack summaries.
- **Chair & doctor scheduling:** Enforces Chair 1 to Chair 3 availability, doctor duty windows, and a `15 min` sterilization turnover buffer between appointments. Exact 15-minute clearance passes; any overlap or gap under 15 minutes is flagged. Verifies consent and panoramic X-ray (OPG) hold before queuing `24h` and `2h` WhatsApp reminders.
- **Billing & HMO:** Separates VAT-exempt medical items (`₱1,500` consult + OPG, `₱2,500` prophylaxis) from 12% VAT aesthetic services (`₱10,000` whitening + `₱1,200` VAT), and caps Maxicare `LOA-MAX-2026-0914` coverage at `₱4,000` (`₱5,000` annual cap, `₱1,000` remaining).
- **Inventory & expiry:** Tracks par levels and shelf-life cutoffs (`QUARANTINE` under 30 days, `USE_FIRST` under 60 days, `OK` otherwise).

---

## The 20 Roles (10 AI Agents, 10 Fixed Automations)

One fictional patient journey (**Camille Reyes**, `KDC-2026-0418`) anchors the clinic operations across 5 departments:

| Department | Workflow Story | AI Agents (10) | Fixed n8n Automations (10) | Dedicated n8n App Nodes |
| --- | --- | --- | --- | --- |
| **1. Patient Intake & Triage** (5 roles, hero) | WhatsApp inquiry to approved triage reply | `intake-lead`, `policy-research`, `triage-writer`, `privacy-check` | `clinical-guard` | WhatsApp Trigger, Google Sheets, Slack, WhatsApp |
| **2. Appointment & Recall** (3 roles) | Booking request to calendar hold and reminders | `booking-writer` | `slot-check`, `prep-check` | Form Trigger, Google Sheets, Google Calendar, Slack, WhatsApp |
| **3. Billing & HMO** (4 roles) | Visit charges to approved statement and draft | `billing-writer` | `fee-check`, `hmo-check`, `qbo-sync` | Google Sheets, QuickBooks Online, Slack, Gmail |
| **4. Post-Visit Care** (4 roles) | Discharge notes to aftercare check-in and recall | `aftercare-writer`, `feedback-analyst` | `checkin-schedule`, `recall-rule` | Google Sheets, Airtable, Slack, WhatsApp |
| **5. Inventory & Expiry** (4 roles) | Stock scan to supplier PO and expiry alerts | `reorder-writer`, `inventory-checker` | `par-check`, `expiry-check` | Google Sheets, Airtable, Slack, Gmail |

Role count check:

- Patient Intake & Triage: 4 AI, 1 Automation (5)
- Appointment & Recall: 1 AI, 2 Automation (3)
- Billing & HMO: 1 AI, 3 Automation (4)
- Post-Visit Care: 2 AI, 2 Automation (4)
- Inventory & Expiry: 2 AI, 2 Automation (4)
- **Total: 10 AI agents, 10 automations (20 roles)**

### Hero Send-Back Workflow: Patient Intake & Triage (`mustSendBack: true`)

Camille Reyes asks via WhatsApp about lower-right molar sensitivity, whether she should take `500mg amoxicillin`, and pricing for porcelain veneers (`₱18,500/tooth`).

1. **Draft 1 (flagged by `clinical-guard`):** Mentions `impacted pericoronitis`, recommends `500mg amoxicillin`, includes a permanent guarantee, misquotes veneers at `₱15,000`, and omits the `₱1,500` consult + OPG fee.
2. **Send-back loop:** Deterministic guardrails reject Draft 1 and return specific rule findings to the writer. No mistake is planted in any AI prompt.
3. **Draft 2 (passes checks):** Removes all diagnoses, prescriptions, and guarantees; quotes exact official fees (`₱1,500` consult + OPG, `₱12,000` surgical extraction estimate pending exam, `₱18,500/tooth` porcelain veneer); cites RA 10173 consent; pauses for **Dr. Bianca Santos** in Slack.

---

## Hermes Role Files (10 Tool-Free Identities)

Stored in `integrations/hermes/clinic/roles/`:

- `demo-clinic-lead.md` (Intake coordinator, `intake-lead`)
- `demo-clinic-policy.md` (Clinic policy lookup, `policy-research`)
- `demo-clinic-triage.md` (Triage reply writer, `triage-writer`)
- `demo-clinic-privacy.md` (RA 10173 & claim checker, `privacy-check`)
- `demo-clinic-booking.md` (Booking confirmation writer, `booking-writer`)
- `demo-clinic-billing.md` (Patient statement writer, `billing-writer`)
- `demo-clinic-aftercare.md` (Aftercare guide writer, `aftercare-writer`)
- `demo-clinic-feedback.md` (Patient feedback summary, `feedback-analyst`)
- `demo-clinic-reorder.md` (Supplier PO & alert writer, `reorder-writer`)
- `demo-clinic-inv-check.md` (Stock & lot cross-checker, `inventory-checker`)

Every role file grants zero write tools or external access, treats incoming messages as untrusted data, prohibits em dashes, and returns strict JSON only.

---

## Repository Artifacts

- Deterministic rule engines, unit tests, sample payloads, and sanitized n8n workflows (`active: false`, zero `httpRequest` nodes, placeholder IDs only):
  - `integrations/n8n/clinic-intake/`
  - `integrations/n8n/clinic-scheduling/`
  - `integrations/n8n/clinic-billing/`
  - `integrations/n8n/clinic-postcare/`
  - `integrations/n8n/clinic-inventory/`
- Run JSONs: `src/content/clinic-runs/{intake,scheduling,billing-hmo,post-care,inventory}.json`
- Dashboard dataset & route: `src/components/agent-dashboard/clinic-data.ts`, `src/app/clinic-demo/page.tsx`

---

## Guardrails

- Always say **"20 roles"** (**10 AI agents, 10 automations**), never describe the fixed automations as AI agents.
- Zero em dashes in visible UI text, role prompts, docs, or generated messages.
- Zero real Google Sheet, Google Calendar, Drive, Slack, QuickBooks, or WhatsApp IDs or credentials committed to git.
- Keep every department workflow inactive (`active: false`) with zero `httpRequest` nodes.
- Never plant mistakes in AI prompts to force send-backs.
- Keep clinical disclaimers explicit: only a licensed dentist can examine, diagnose, or prescribe.
