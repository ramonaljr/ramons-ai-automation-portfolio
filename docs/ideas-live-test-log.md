# Ideas Live End-to-End Test Log

Record live verification runs here once the worker (`pnpm ideas:worker`) is running against production Supabase.

## 1. Automation Outcome Run (`auto@2`)
- **Run folder:** `runs/YYYY-MM-DD-<slug>`
- **Started from:** `/dashboards/ideas` (or `/dashboard#ideas`)
- **Mode:** Niche + Outcome | Client Engagement (`For client: ...`)
- [ ] Intake chat completed (<=4 questions, `00-intake.md` has `flow: outcome`)
- [ ] Research completed (`01-research.md`, verbatim <=25w quotes, coverage warnings if any)
- [ ] Current process map + leaks + baseline + economics generated (`02-map.md`)
- [ ] Stop 1 (Targets gate): edited target in UI, invalid direction/range blocked, valid targets applied
- [ ] Design + Impact scored by `score_auto.py` (agency builder rate, net/hr ranking)
- [ ] Stop 2 (Build gate): selected automations, Scoreboard & Net chart updated live
- [ ] Briefs + Exports + Checklist generated (`06-briefs.md`, `exports/`)
- [ ] Word report + ZIP downloaded (with and without `"Include pricing"`)
- [ ] Imported `<A#>.n8n.json` into hosted n8n and verified nodes/connections (including form-based `wait_approval` if present)
- [ ] Added selected automation to client engagement's Opportunity Matrix (verified recurring hours, not build effort)
- [ ] Saved Week 1 Pilot Result check-in

## 2. Business Idea Run (`run@1` — `mode: idea`)
- **Run folder:** `runs/YYYY-MM-DD-<slug>`
- **Started from:** `/dashboards/ideas` -> Business Ideas -> **Test my idea**
- [ ] Intake chat completed (`mode: idea`, `seed` recorded)
- [ ] Research (`01-check.md`) validated (`PER_DOMAIN <= 3`, supplemental files merged)
- [ ] Pain points diagnosed (`02-diagnose.md`, `S#` evidence only) and Gate 1 answered
- [ ] Ideas generated (`03-ideas.md`, `I1` has `seed: true`)
- [ ] Judge ran blinded (`judge-input.yaml` + `judge-intake.yaml`, `C#` remapped and unblinded, `recommendation: build|narrow|skip` present)
- [ ] Gate 2 answered from Shortlist / Chat and Compare Finalists checked
- [ ] Briefs generated with `economics` (`pricing_model`, `target_wtp_evidence`, `estimated_build_cost`, `path_to_first_10k_mrr`)
- [ ] Word `.docx` report downloaded

## 3. Worker Controls & Resilience
- [ ] Pause queue -> new run stays `queued` -> Resume queue -> run starts
- [ ] Cancel running run -> retry -> run resumes from last valid stage (`retry_after` cleared)
