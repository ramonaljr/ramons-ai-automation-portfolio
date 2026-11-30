---
stage: briefs
items:
- id: I5
  problem: 'Callers who reach a dental office and cannot connect with anyone rarely leave a voicemail.
    A vendor-sponsored piece claims 86% will call another practice, and that front-desk multitasking,
    not indifference, is why calls go unanswered (S27, https://www.dentaleconomics.com/sponsored/article/55402516/ai-helps-extend-front-office-teams).
    Practices reportedly miss 30-38% of business-hours calls, with 60-65% being new-patient calls worth
    about $1,000 each in year one (S26, https://dentaleconomics.com/practice/article/55385634/the-economics-of-missed-calls-quantifying-revenue-loss-in-dental-practices).
    Lunch is worst, up to 68% missed (S7). All figures are vendor-sourced and should be treated as unverified.

    '
  solution: A missed or after-hours call triggers an instant text from the clinic's own number. Claude
    runs a short SMS conversation to capture name, new or existing patient, reason for visit and insurance,
    then sends a booking link or open-slot options and drops a summary task into the front-desk inbox.
    No PMS write-back is needed because staff confirm the booking.
  mvp: Twilio number (or forwarding from the clinic VoIP on no-answer) into an n8n webhook, a Claude-driven
    SMS flow with a fixed intake script and an escape hatch to a human, a booking link (Calendly or the
    clinic's own), and a daily email digest of captured leads. Run it live at one friendly clinic for
    the second week, with an opt-out line and quiet hours built in.
  first_customers: 'Solo and 2-dentist US practices that are not on Weave and have no AI receptionist.
    Find the first 10 through: (1) dentists in the builder''s personal network and local practices called
    or visited at lunch hour (the missed-call pain is directly demonstrable by calling at 12:15); (2)
    Facebook groups such as Dentist Entrepreneurs and Dental Practice Management groups, plus r/Dentistry;
    (3) local dental society meetings and study clubs; (4) cold calls during lunch to practices that go
    to voicemail, which doubles as proof of the problem.

    '
  risks: '1. Telecom compliance (10DLC registration, TCPA consent for texting callers, and the health-adjacent
    nature of the conversation) — register the Twilio brand and campaign on day one, text only people
    who just called, include opt-out wording, collect no clinical details in SMS, and have a lawyer-reviewed
    template.

    2. Crowded field with Weave, Dentina, Viva and Smith.ai (S13, S14), and Weave being acquired (S15)
    — compete on solo-practice pricing and simplicity, not feature breadth, and position as a text-back
    layer that sits beside any phone system.

    3. Vendor-sourced missed-call stats may overstate the problem — measure each pilot clinic''s actual
    missed-call log for two weeks before promising ROI.

    '
  next_steps:
  - Register a Twilio number and start the 10DLC brand and campaign registration, then build the missed-call
    to SMS intake flow in n8n with Claude
  - Call 20 local solo dental practices at 12:15 pm and log how many go to voicemail or ring out, then
    offer the 10 worst a free two-week pilot
  - Install the pilot at one clinic by end of week and log every missed call, text sent, reply and booking
    to build a real recovered-patient number
- id: I18
  problem: 'Dental AI front-desk tools are priced for groups. Weave''s AI Receptionist is quote-only in
    blocks of 100 call credits per location and stops answering when credits run out (S13, https://www.eesel.ai/blog/ai-receptionist-for-dentists).
    Viva AI runs $349-1,199 a month with credits burning at 10 per call-minute and live transfer only
    from the $899 tier, while Arini and Weave AI are quote-only (S14). Zuub is listed at about $299 per
    user per month, pricing out solo practices (S17). Meanwhile the underlying pains, missed calls (P3)
    and no-shows near 15% costing $200-400 each (S30), are severe for solo practices.

    '
  solution: A productized, flat-monthly bundle for solo practices that deploys two templated n8n flows
    per clinic, missed-call text-back and a tiered no-show reminder sequence (7 days, 2 days, 3 hours
    with one-tap confirm), with no credits, no per-minute fees and no quote call. Published price, month-to-month,
    set up in under a day.
  mvp: One parameterized n8n template (clinic name, hours, booking link, reminder timing, staff alert
    address) deployed from a single config form, plus a one-page price sheet and a Stripe payment link.
    Prove it by onboarding two clinics in two weeks, the missed-call text-back from I5 plus reminders
    driven by a daily schedule export or Google Calendar feed.
  first_customers: 'Owners of solo and small (1-2 dentist) US practices that find Weave and Viva too expensive
    or too opaque. Find the first 10 by: (1) the same lunch-hour call test as I5 to identify practices
    with no automation; (2) dentist Facebook groups and r/Dentistry threads complaining about Weave pricing
    or contracts; (3) local dental society and study-club networks; (4) practices using Open Dental, whose
    open APIs and cheaper price point (S11, S12) suggest cost-conscious owners.

    '
  risks: '1. Modest revenue per client (a flat fee in the low hundreds) means many clients are needed
    and support load scales with count — templatize hard, keep scope to two flows, and track hours per
    client from the first pilot.

    2. Dentistry Automation already sells cheap bundles at $249 a month (S16) and reminders are table
    stakes in most PMS software — differentiate on the missed-call text-back plus a transparent flat price
    and no contract, and validate that pilot clinics are not already getting reminders from their PMS.

    3. Per-clinic setup variance (phone systems, schedule export format) could eat the 20 hrs a week —
    restrict launch to clinics with a forwardable phone line and a calendar or export feed, and refuse
    custom work.

    '
  next_steps:
  - Draft the one-page flat-price offer (setup, monthly fee, what is included and excluded) and a Stripe
    payment link
  - Turn the I5 text-back flow plus a 7-day, 2-day, 3-hour reminder flow into one parameterized n8n template
    with a per-clinic config form
  - Pitch the bundle to 10 solo practices from Facebook groups and local calls, and close two pilots at
    a discounted founding price
---
# Briefs
