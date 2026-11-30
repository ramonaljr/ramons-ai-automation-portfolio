---
stage: ideas
items:
- id: I5
  title: Missed Call Text-Back and Booking
  solves:
  - P1
  pitch: 'Trigger: a missed or after-hours call via Twilio or the clinic VoIP; n8n instantly texts the
    caller, Claude handles a short SMS conversation and offers open slots from a booking link. Callers
    who will not leave voicemail and dial the next practice (P3) get a response within seconds.'
  stretch: false
- id: I18
  title: Flat-Fee Solo Practice Automation Bundle
  solves:
  - P1
  - P2
  pitch: 'Trigger: onboarding a solo practice; a templated n8n bundle of missed-call text-back and reminder
    sequences deployed per clinic at a flat monthly price with no credits or quotes. Answers the per-location,
    credit-based and quote-only pricing that misfits solo practices (P11) while covering missed calls
    (P3) and no-shows (P5).'
  stretch: false
- id: I6
  title: Lunch-Hour AI Receptionist Overflow
  solves:
  - P1
  pitch: 'Trigger: calls ring out during lunch or when the front desk is busy; a voice agent answers,
    captures new-patient details and reason for visit, and drops a task and summary into the clinic inbox.
    Stops unanswered calls (P3) and lightens the short-staffed front desk (P6).'
  stretch: false
- id: I11
  title: Cancellation Backfill Waitlist
  solves:
  - P2
  - P1
  pitch: 'Trigger: a cancellation or unconfirmed slot; n8n texts a ranked waitlist and fills the chair
    on first yes. Recovers the revenue of empty chairs from no-shows (P5) and reuses leads from callers
    who would otherwise be lost (P3).'
  stretch: false
- id: I10
  title: Tiered No-Show Reminder Sequence
  solves:
  - P2
  pitch: 'Trigger: appointment created; n8n sends SMS and email at 7 days, 2 days and 3 hours with one-tap
    confirm or reschedule, and escalates unconfirmed patients to a staff call list. Fixes the weak confirmation
    behind no-shows near 15 percent that cost 200 to 400 dollars each (P5).'
  stretch: false
---
# Ideas
