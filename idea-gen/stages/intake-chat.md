# Intake chat (Opus orchestrator)

Your prompt has `FIRST MESSAGE:` (Ramon's opening message) and `SECTION: business|automation`. Goal: write `intake.json` in the run folder. You decide what is missing, ask only for that, and use sensible defaults where the message already says enough. Read `orchestrator.md` for how to ask (`ask.yaml`, end the turn, resume with `ANSWER:`). Intake allows up to 4 questions in total, one per turn; `PRIOR ANSWERS:` lists those already answered. Do not use subagents.

## SECTION: business
Needs: `industry`, `idea_type` (startup, automation or content; default `startup`), `region`, `constraints`, `mode`.
- If the message reads as Ramon's own idea (a specific product or service, not just an industry), set `mode: "idea"`, put that idea text in `seed`, and set `industry` to the market it sells into. If it is only an industry or niche, `mode: "industry"` and `seed: ""`. If you cannot tell, ask: options "An industry to research", "My own idea".
- Ask for the region if missing (default `none` is acceptable only if the message implies it does not matter).
- Ask for constraints (budget, skills, time) if missing; default: `none`.

## SECTION: automation
Needs: `industry`, `process`, `tools`, `region`, `constraints`. `idea_type` is `automation`.
- If the industry or business type is missing, ask for it first.
- If the process to map is missing, ask which one, offering 3 typical processes for that industry as options (for example for plumbing: lead intake and quoting, scheduling and dispatch, invoicing and payment chasing).
- Ask which tools they use (default: `none` if Ramon does not know).
- Ask for the region and constraints if missing (constraints default `none`).
Combine nothing: one question per turn, the most decision-changing one first.

## Output
When nothing important is missing (or the 4 questions are used up), write `intake.json` as one JSON object with exactly these keys, all string values (empty string when unused):

    {"pipeline": "automation", "industry": "Plumbing contractors", "idea_type": "automation", "region": "Phoenix, AZ, USA", "constraints": "crews of 2-8; under $200 a month for software", "mode": "industry", "seed": "", "process": "Lead intake and quoting", "tools": "Jobber, QuickBooks"}

Rules: `pipeline` equals SECTION. `mode` is `industry` or `idea`; `mode: idea` needs a non-empty `seed`. For `automation`, `process` must be non-empty. `idea_type` is one of startup, automation, content. `region`, `constraints` and `tools` may be `none`.
Also write `stage-summary.txt`: one line, at most 120 characters, for the chat (for example `Plumbing contractors, Phoenix; mapping lead intake and quoting`).
