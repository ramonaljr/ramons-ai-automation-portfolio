# Ramon A. Vallejera, Jr. — AI Automation Portfolio

> **AI Automation Specialist** based in the Philippines. 10 years of finance & accounting domain expertise combined with an MBA, building autonomous n8n workflows, Claude & OpenAI agent integrations, and Python business automations.

[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue.svg)](https://www.typescriptlang.org/)
[![Next.js](https://img.shields.io/badge/Next.js-16-black.svg)](https://nextjs.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-38bdf8.svg)](https://tailwindcss.com/)
[![pnpm](https://img.shields.io/badge/pnpm-9.x-orange.svg)](https://pnpm.io/)

---

## ⚡ Highlights & Specializations

- **n8n AI Agents & Workflow Automation**: Production-grade n8n automations (cloud & self-hosted) with error handling, triggers, and webhook integrations.
- **Financial & Accounting Process Automation**: Automated invoice processing, vendor reconciliations, reporting workbooks, and multi-step approval workflows (QuickBooks, SAP, Sage, Excel).
- **Claude, OpenAI & Gemini Integration**: Prompt engineering, structured document extraction, and AI agent architectures.
- **Business Systems & API Integrations**: End-to-end sync across Google Workspace, Airtable, Telegram, Gmail, and custom REST APIs.

---

## 🛠 Tech Stack

- **Framework**: [Next.js](https://nextjs.org/) (App Router, React 19)
- **Styling & UI**: [Tailwind CSS v4](https://tailwindcss.com/), [Shadcn UI](https://ui.shadcn.com/), [Motion](https://motion.dev/)
- **3D Graphics & Physics**: [Three.js](https://threejs.org/), [@react-three/fiber](https://r3f.docs.pmnd.rs/), [@react-three/rapier](https://github.com/pmndrs/react-three-rapier)
- **Language**: [TypeScript](https://www.typescriptlang.org/)
- **Package Manager**: [pnpm](https://pnpm.io/)

---

## 🚀 Getting Started

### Prerequisites

- [Node.js 20+](https://nodejs.org/)
- [pnpm 9+](https://pnpm.io/)

### Installation

1. **Clone the repository:**
   ```bash
   git clone https://github.com/ramonaljr/ramons-ai-automation-portfolio.git
   cd ramons-ai-automation-portfolio
   ```

2. **Install dependencies:**
   ```bash
   pnpm install
   ```

3. **Start the development server:**
   ```bash
   pnpm dev
   ```
   Open [http://localhost:3000](http://localhost:3000) with your browser to view the portfolio.

4. **Build for production:**
   ```bash
   pnpm build
   pnpm start
   ```

---

## Idea runs

The dashboard's **Ideas** tab has two sections. **Automation** maps an existing process and designs workflows to improve it. **Business Ideas** researches a market, filters pain points, and judges potential products or services. The run header links to pending approvals and completed work. Business results appear by stage, and the shortlist can be sorted by a judge criterion before choosing briefs.

**How it runs.** A worker on the Mac polls Supabase and advances each run with headless Claude Code (`claude -p`). Opus orchestrates every stage. Each stage loads only the Sonnet and Haiku subagents it can use, and intake runs without subagents. When Claude provides token counts, the worker logs input, output, cache counts, duration, resume status, and outcome by stage. Compare like-for-like runs, including retries, before changing model defaults. The sessions are locked down: no Bash, no MCP, no user settings, a clean environment, and file access scoped to the run folder.

**Automation runs (outcome flow).** Start with a niche and an outcome, or pick a client under **For client**. Confirm targets after the process map, then choose workflows after reviewing their impact. New runs rank workflows by monthly net value per build hour and show why dollar estimates are unavailable when inputs are missing. The dashboard and report combine KPI gains only when each contribution has evidence that it covers distinct work. Once your workflows are running, save results at weeks 1, 4, and 12 under **Pilot results**.

**Business Ideas.** Open **Compare finalists** after judging to put two or three ideas side by side. The comparison shows the best evidence for each idea and what to find out next.

**Outputs.** Process maps, problems, impact estimates (always ranges) and briefs, plus workflow exports for n8n, Make and Zapier (credentials are placeholders). Outcome runs also keep stage files (`00-intake.md` to `06-briefs.md`, `exports/`). The report downloads as a Word file, with an "Include pricing" option; for Automation runs it is a zip with the workflow files and a checklist per automation.

**Setup**

1. Run `supabase/dashboard.sql` in your Supabase project.
2. Set these in `.env.local` (names only here):
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `IDEA_OWNER_ID`
   - `IDEA_ORCHESTRATOR_MODEL` (default `opus`)
   - `IDEA_WORKER_MODEL` (default `sonnet`; the older `IDEA_MODEL` is still read as a fallback)
   - `IDEA_LIGHT_MODEL` (default `haiku`)
   - `IDEA_ORCHESTRATOR_FALLBACK` (default `sonnet`, used if the orchestrator model hits a usage limit)
3. Start the worker: `pnpm ideas:worker` (foreground) or `pnpm ideas:worker:install` (launchd, runs in the background; `pnpm ideas:worker:uninstall` removes it).
4. Tests: `node --test scripts/` and `cd idea-gen && uv run -q --with pyyaml --with pytest pytest -q`.

The worker handles one run at a time. If Claude's usage limit is hit, the run is queued and resumes by itself when the limit resets.

---

## 📬 Contact & Connect

- **GitHub**: [@ramonaljr](https://github.com/ramonaljr)
- **Location**: Philippines

## Deployment

Hosted on Vercel, deployed from `main`.

- **Git deploys** are enabled for `main` only via `vercel.json`. Feature
  branches do not consume a build. The repo shipped with
  `"deploymentEnabled": false`, which silently ignored every push — if
  deployments stop firing, check that flag first.
- The production domain is **ramonvallejera.com**. Everything that emits an
  absolute URL — canonicals, Open Graph, sitemap, robots, JSON-LD — reads it
  through `src/lib/site.ts`, whose fallback is that domain. Set
  **`NEXT_PUBLIC_APP_URL`** only to override it for a preview or staging
  deploy; it is inlined at build time, so changing it needs a fresh build.
- If the domain ever changes, update the fallback in `src/lib/site.ts` and the
  `SITE_URL` default in `.github/workflows/booking-uptime.yml`.
