---
stage: briefs
items:
  - id: A1
    promise: Every call that rings out while the owner is on a job gets a text back within a minute, so fewer leads go to the next company.
    kpis:
      - kpi: answered leads %
        baseline: 67-70%
        target: 85-92%
        measure: Leads answered or texted within 5 minutes, divided by all leads, counted weekly from the phone log and the web form inbox
        check_at:
          week1: Every missed call in the week got a text, and the owner saw each alert
          week4: Answered leads at 78% or more
          week12: Answered leads at 85-92%
    risks:
      - The texting number is not registered for business texts, so messages are blocked; register it before launch
      - A text goes to someone who asked not to be contacted; keep a stop list and honour replies of STOP
    build_outline:
      - Get a business number and register it for business texts
      - Build the missed-call webhook that fires the text-back and the owner alert
      - Test with 10 real missed calls, then switch it on for weekday hours first
    client_inputs:
      - The business number that customers call
      - The owner phone number for alerts
    pilot: Two weeks on weekdays, comparing answered leads to the previous two weeks, then turn on evenings and weekends.
    pricing:
      setup_usd: {low: 1200, high: 2000}
      monthly_usd: {low: 150, high: 300}
      outcome_fee: {per: extra job booked from a recovered lead, usd: 40}
      math: "Setup: 8 to 14 build hours x $150 an hour = $1,200 to $2,100, rounded to $1,200-$2,000. Monthly: about 5% of the $3,440 low-case value = $170, with run cost $20-$30 included"
      assumptions:
        - The owner agrees to count a recovered lead as a lead that was texted and later booked
        - Twilio costs are paid by the client directly
  - id: A3
    promise: Booked customers get a reminder the day before, so fewer slots go empty.
    kpis:
      - kpi: booked jobs per week
        baseline: 11-15
        target: 14-18
        measure: Jobs on the calendar with a completed status each week, from Jobber
        check_at:
          week1: Reminders went to every job booked for the next day
          week4: Booked jobs per week at 12-16
          week12: Booked jobs per week at 14-18
    risks:
      - A reminder goes to the wrong person after a reschedule; read the date and phone from the job at send time, never from a copy
    build_outline:
      - Pull tomorrow's jobs from Jobber every afternoon
      - Send the reminder text with a YES or CALL reply
      - Test on 5 jobs and check each reply lands with the office person
    client_inputs:
      - The Jobber API URL
      - The business number that customers call
    pilot: One week on half the jobs, comparing no-shows with the other half.
---
# Briefs

A1 gets a missed call answered by text within a minute and tells the owner. A3 reminds booked customers the day before. A1 includes an optional pricing offer; A3 is left without one.
