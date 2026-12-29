# Bookkeeper Workbook Templates (Standalone Period-End Close)

Ready-to-upload `.xlsx` workbooks compatible with **Google Sheets** and **Microsoft Excel** for the standalone Philippine BIR & PFRS for SMEs Period-End Close workflow.

> **Sample data notice:** All rows use fictional companies, sample TINs, and `@example.com` emails.

## Files

| File | Tabs | Purpose |
| :--- | :--- | :--- |
| `Firm_Masterlist_BIR_Rules.xlsx` | `Clients_Registry`, `ATC_Rates`, `Chart_of_Accounts`, `BIR_Deadlines` | One shared firm-wide registry and tax rule reference. |
| `Client_Workbook_Template_FY2026.xlsx` | `Client_Profile`, `Sales_Ledger`, `Purchases_Expenses`, `Payroll_Comp`, `Final_WT_Ledger`, `Opening_TB_Adjustments`, `Period_Status`, `Auto_BIR_Summary`, `Auto_TB_and_FS`, `Lookup_Rules` | Standardized client workbook pre-loaded with the tied-out **Bayview Trading Corp. Q1 2026** example. |

## Hybrid Tiered Data Architecture

- **Tier 1 (Micro / Sole Prop / Low-Volume SME):** Use `Client_Workbook_Template_FY2026.xlsx` directly in Google Sheets. Bookkeepers only edit **cream `[Input]` columns** (with dropdown validation). **Ice-blue `[Auto]` columns** hold live formulas using universally supported functions (`IF`, `IFERROR`, `ROUND`, `SUM`, `SUMIF`, `VLOOKUP`, `MAX`, `LEFT`).
- **Tier 2 (VAT Corporations / Audited FS Clients):** Keep **QuickBooks Online or Xero** as the primary General Ledger (for bank feeds, AR/AP aging, and audit logs) and run the n8n Period-End Close workflow on top for Philippine BIR ATCs, `1601-EQ` QAP/`2307`, `2550Q` SLSP, EOPT Act invoice checks, RR 10-2002 EAR caps, CREATE Act 20% RCIT vs 2% MCIT, and PFRS Notes 1-11.

## Uploading to Google Sheets & Wiring to n8n

1. Upload both `.xlsx` files to a dedicated Google Drive folder and save them as Google Sheets (`File -> Save as Google Sheets`).
2. Copy the Google Sheet ID of each client workbook into the `Workbook_Sheet_ID` column of `Clients_Registry` in the Firm Masterlist.
3. Protect the `[Auto]` columns and the `Auto_BIR_Summary`, `Auto_TB_and_FS`, and `Lookup_Rules` tabs so bookkeepers cannot accidentally overwrite formulas.
4. Wire your Google Sheets credentials and `Workbook_Sheet_ID` into `integrations/n8n/accounting-period-close/period-end-close.json` (kept `active: false` in the repository).
5. When a period is reconciled, flip `Period_Status!D` from `Open` to `Ready_for_Close` to trigger the close workflow.

## Pre-Loaded Bayview Q1 2026 Tie-Outs

- **Trial Balance (`Auto_TB_and_FS`):** Debits = Credits = `PHP 2,323,600.00` (`BALANCED`)
- **Balance Sheet:** Total Assets = Total Liabilities + Equity = `PHP 1,451,000.00` (`BALANCED`)
- **Cash Flow Ending Cash:** `PHP 1,223,000.00` (`TIED` to Balance Sheet Cash)
- **BIR Cross-Form Tie-Outs (`Auto_BIR_Summary` vs FS):** `1601-C` (`12,000`), `1601-EQ` (`10,000`), `1601-FQ` (`5,000`), `2550Q` Sales (`1,000,000`), `2550Q` Payable (`48,000`), `1702Q` Payable (`28,600`) all show `0.00` difference (`TIED`).

## Regenerating Templates

Run the zero-dependency Python 3 generator from the repository root:

```bash
python3 integrations/n8n/accounting-period-close/generate-templates.py
```
