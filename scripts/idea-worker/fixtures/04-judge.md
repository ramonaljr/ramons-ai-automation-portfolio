---
stage: judge
items:
- id: I5
  reasons:
    demand: Strongest sourced demand, with 30-38 percent missed calls and 86 percent callers not leaving
      voicemail (P3, S26, S27); caveat is vendor-sourced figures.
    competition: Weave, Dentina, Viva and Smith.ai all sell here (S13, S14) so it is crowded, but their
      pricing leaves solo gaps (P11).
    effort: Twilio plus n8n plus Claude SMS is a few days of work and a well-trodden pattern.
    money: Each new-patient call is worth roughly 1,000 dollars in year one (S26), though flat pricing
      caps revenue per clinic.
    fit: Squarely n8n plus Claude and fits a 20 hrs a week solo schedule with no PMS write-back needed.
  scores:
    demand: 5
    competition: 2
    effort: 5
    money: 3
    fit: 5
- id: I18
  reasons:
    demand: Per-location, credit and quote-only pricing misfits solo clinics (P11, S13, S14, S17) while
      P3 and P5 are severe.
    competition: Weave and Viva are credit based and quote driven (S13, S14), though cheap bundles like
      Dentistry Automation exist (S16).
    effort: Reuses templated n8n flows per clinic; deployment and billing work scales with clients but
      each is small.
    money: Flat monthly fees from solo practices give modest revenue per client.
    fit: Matches solo builder constraints and the pricing gap exactly; no heavy integrations.
  scores:
    demand: 4
    competition: 3
    effort: 4
    money: 3
    fit: 5
- id: I6
  reasons:
    demand: Lunch is the worst miss window, up to 68 percent (P3, S7) and the front desk is stretched
      thin (P6, S6); figures are vendor-sourced.
    competition: Weave, Arini, Viva and Dentina all sell AI receptionists (S13, S14) and Weave is being
      bought for 650M (S15).
    effort: Voice agents via Vapi or Retell are buildable, but booking without PMS write-back means only
      message capture.
    money: Higher ticket than SMS because it replaces answering labor, at 300-1,200 per month price points
      (S14).
    fit: Doable with Vapi plus n8n, but voice quality and call transfer add support load for one person.
  scores:
    demand: 4
    competition: 2
    effort: 3
    money: 4
    fit: 3
- id: I11
  reasons:
    demand: Empty chairs from no-shows cost real money (P5, S30) and lost callers can seed a list (P3,
      S27); direct evidence of waitlist demand is thin.
    competition: Few cited tools focus on automated chair backfill, though some PMS and Weave bundle similar
      features.
    effort: SMS waitlist ranking in n8n is easy but without write-back staff must confirm the booking
      manually.
    money: Filling a 200-400 dollar chair (S30) several times a month pays for itself, a good value story.
    fit: Light n8n plus SMS build that fits the solo constraints.
  scores:
    demand: 3
    competition: 3
    effort: 4
    money: 3
    fit: 4
- id: I10
  reasons:
    demand: No-shows near 15 percent costing 200-400 dollars each (P5, S30), but only one vendor-sourced
      citation.
    competition: Reminders are table stakes in every PMS and in Weave and Dentistry Automation (S13, S16),
      so it is a crowded space.
    effort: Simple scheduled SMS and email flows in n8n; the easiest build in the set.
    money: Real recovered revenue per clinic, but reminders are cheap and widely bundled, limiting price.
    fit: Textbook n8n automation with minimal PMS needs beyond a schedule export.
  scores:
    demand: 3
    competition: 2
    effort: 5
    money: 2
    fit: 5
---
# Judge

**I5 Missed Call Text-Back and Booking.** Demand: Strongest sourced demand, with 30-38 percent missed calls and 86 percent callers not leaving voicemail (P3, S26, S27); caveat is vendor-sourced figures. Competition: Weave, Dentina, Viva and Smith.ai all sell here (S13, S14) so it is crowded, but their pricing leaves solo gaps (P11). Effort: Twilio plus n8n plus Claude SMS is a few days of work and a well-trodden pattern. Money: Each new-patient call is worth roughly 1,000 dollars in year one (S26), though flat pricing caps revenue per clinic. Fit: Squarely n8n plus Claude and fits a 20 hrs a week solo schedule with no PMS write-back needed.

**I6 Lunch-Hour AI Receptionist Overflow.** Demand: Lunch is the worst miss window, up to 68 percent (P3, S7) and the front desk is stretched thin (P6, S6); figures are vendor-sourced. Competition: Weave, Arini, Viva and Dentina all sell AI receptionists (S13, S14) and Weave is being bought for 650M (S15). Effort: Voice agents via Vapi or Retell are buildable, but booking without PMS write-back means only message capture. Money: Higher ticket than SMS because it replaces answering labor, at 300-1,200 per month price points (S14). Fit: Doable with Vapi plus n8n, but voice quality and call transfer add support load for one person.

**I10 Tiered No-Show Reminder Sequence.** Demand: No-shows near 15 percent costing 200-400 dollars each (P5, S30), but only one vendor-sourced citation. Competition: Reminders are table stakes in every PMS and in Weave and Dentistry Automation (S13, S16), so it is a crowded space. Effort: Simple scheduled SMS and email flows in n8n; the easiest build in the set. Money: Real recovered revenue per clinic, but reminders are cheap and widely bundled, limiting price. Fit: Textbook n8n automation with minimal PMS needs beyond a schedule export.

**I11 Cancellation Backfill Waitlist.** Demand: Empty chairs from no-shows cost real money (P5, S30) and lost callers can seed a list (P3, S27); direct evidence of waitlist demand is thin. Competition: Few cited tools focus on automated chair backfill, though some PMS and Weave bundle similar features. Effort: SMS waitlist ranking in n8n is easy but without write-back staff must confirm the booking manually. Money: Filling a 200-400 dollar chair (S30) several times a month pays for itself, a good value story. Fit: Light n8n plus SMS build that fits the solo constraints.

**I18 Flat-Fee Solo Practice Automation Bundle.** Demand: Per-location, credit and quote-only pricing misfits solo clinics (P11, S13, S14, S17) while P3 and P5 are severe. Competition: Weave and Viva are credit based and quote driven (S13, S14), though cheap bundles like Dentistry Automation exist (S16). Effort: Reuses templated n8n flows per clinic; deployment and billing work scales with clients but each is small. Money: Flat monthly fees from solo practices give modest revenue per client. Fit: Matches solo builder constraints and the pricing gap exactly; no heavy integrations.
