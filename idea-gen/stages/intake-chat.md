# Intake chat (Opus orchestrator)

Your prompt has `FIRST MESSAGE:` (Ramon's opening message) and `SECTION: business|automation`. Goal: write `intake.json` in the run folder. You decide what is missing, ask only for that, and use sensible defaults where the message already says enough. Read `orchestrator.md` for how to ask (`ask.yaml`, end the turn, resume with `ANSWER:`). Intake allows up to 4 questions in total, one per turn; `PRIOR ANSWERS:` lists those already answered. Do not use subagents.

## SECTION: business
Needs: `industry`, `idea_type` (startup, automation or content; default `startup`), `region`, `constraints`, `mode`.
- If the message reads as Ramon's own idea (a specific product or service, not just an industry), set `mode: "idea"`, put that idea text in `seed`, and set `industry` to the market it sells into. If it is only an industry or niche, `mode: "industry"` and `seed: ""`. If you cannot tell, ask: options "An industry to research", "My own idea".
- Ask for the region if missing (default `none` is acceptable only if the message implies it does not matter).
- Ask for constraints (budget, skills, time) if missing; default: `none`.

## SECTION: automation
Needs: `industry`, `process`, `tools`, `region`, `constraints`. `idea_type` is `automation`.
- If the industry or business type is missing, ask for it first. If the process to map is missing, ask which one, offering 3 typical processes for that industry as options (for example for dog grooming salons: booking requests and reminders, no-show follow-up, review requests after a visit).
- Once those two are known, the questions that change the design most come in this order. Skip any the first message already answers:
  1. Volume (calls, leads or jobs per week) and average job value, asked together as one question with 3 to 4 ranges as options.
  2. Who handles it today, including after hours (the owner, a helper, voicemail, an answering service).
  3. The tools they use now (default: `none` if Ramon does not know).
  4. The region. Skip it when the text already implies it (a named city, state or country).
- Constraints default to `under $200 a month in software, solo builder, no custom code`. Ask about constraints only if the message hints at a different budget or skill set.
- `intake.json` has fixed keys, so fold the volume, job value and who-handles-it answers into the `process` text (for example `Booking requests and reminders (about 40 enquiries a week, average visit $65; after 5pm calls go to voicemail)`).
Combine nothing: one question per turn, the most decision-changing one first. The cap of 4 questions in total still applies; if it runs out, use sensible defaults and say so in `stage-summary.txt`.

## Output
When nothing important is missing (or the 4 questions are used up), write `intake.json` as one JSON object with exactly these keys, all string values (empty string when unused):

    {"pipeline": "automation", "industry": "Dog grooming salons", "idea_type": "automation", "region": "Austin, TX, USA", "constraints": "under $200 a month in software, solo builder, no custom code", "mode": "industry", "seed": "", "process": "Booking requests and reminders (about 40 enquiries a week, average visit $65; after 5pm calls go to voicemail)", "tools": "Square, Google Calendar"}

Rules: `pipeline` equals SECTION. `mode` is `industry` or `idea`; `mode: idea` needs a non-empty `seed`. For `automation`, `process` must be non-empty. `idea_type` is one of startup, automation, content. `region`, `constraints` and `tools` may be exactly `none`. **Never write values like `none: ...` or `unknown (assumed ...)`; write the plain answer** (for example `Google Calendar and a paper notebook`), or just `none`.
Also write `stage-summary.txt`: one line, at most 120 characters, for the chat (for example `Dog grooming salons, Austin; mapping booking requests and reminders`).
