/**
 * Copy for /hire-ai-automation-specialist, the page for someone who already
 * wants to hire a person and is comparing freelancers.
 *
 * It is broad on purpose: finance is the proof of care, not the niche. Every
 * claim repeats something the services, FAQs or articles already say. Prices
 * and timelines are not restated here; the page reads them from `ENGAGEMENTS`.
 */

export const HIRE_PATH = '/hire-ai-automation-specialist'

export const HIRE_TITLE = 'Hire an AI Automation Specialist (n8n, Zapier, Make)'

export const HIRE_DESCRIPTION =
  'Freelance AI automation specialist in the Philippines, working worldwide. Fixed price agreed up front, built in your accounts, documented at handover.'

/** What a buyer would say is wrong, what changes, and a build that shows it. */
export const HIRE_PROBLEMS = [
  {
    problem: 'New leads wait hours for a reply',
    fix: 'Every enquiry gets an answer in seconds, a score from rules you agree on, and a named salesperson. If nobody picks it up, a manager is told.',
    service: { label: 'Lead & CRM Automation', href: '/services/lead-crm-automation' },
    build: { label: 'Lead Scoring & Follow-Up', href: '/case-study/solar-lead-scoring-follow-up' }
  },
  {
    problem: 'Your team answers the same questions every day',
    fix: 'An assistant replies on WhatsApp from your own policies and order records, and passes refunds and anything unusual to a person.',
    service: { label: 'AI Voice & Chat Agents', href: '/services/ai-voice-agents' },
    build: { label: 'AI WhatsApp Customer Support Agent', href: '/case-study/ai-customer-support-agent' }
  },
  {
    problem: 'Calls and bookings are missed after hours',
    fix: 'A phone agent checks your real calendar and books, moves or cancels appointments while the caller is still on the line.',
    service: { label: 'AI Voice & Chat Agents', href: '/services/ai-voice-agents' },
    build: { label: 'AI Appointment Setter', href: '/case-study/ai-appointment-setter' }
  },
  {
    problem: 'Someone copies data from one app to another',
    fix: 'Your apps pass the information along themselves. A new order, for example, is checked against live stock before anyone promises it.',
    service: { label: 'App & API Integrations', href: '/services/saas-api-integrations' },
    build: { label: 'Order Stock Check', href: '/case-study/order-stock-check' }
  },
  {
    problem: 'The weekly report is built by hand',
    fix: 'Sales, jobs and ad results become one short report every Monday morning. Fixed rules do the math, and you approve it before the team sees it.',
    service: { label: 'Business Process Automation', href: '/services/business-process-automation' },
    build: { label: 'Weekly Business Report', href: '/case-study/weekly-business-report' }
  },
  {
    problem: 'Unpaid invoices are chased from memory',
    fix: 'Reminders go out on the days you choose, and stop the moment a customer disputes the invoice, until a person has resolved it.',
    service: { label: 'Finance & Accounting Automation', href: '/services/finance-automation' },
    build: { label: 'AI Unpaid Invoice Reminders', href: '/case-study/ai-unpaid-invoice-reminders' }
  }
]

/** Questions to put to any freelancer, each with this one's answer. */
export const HIRE_CHECKS = [
  {
    ask: 'Whose account will it run in?',
    answer: 'Yours. You own the finished workflow and get a full export, so you are never tied to me.'
  },
  {
    ask: 'What happens when a step fails?',
    answer:
      'You get an alert. Important steps retry without creating duplicates, and risky ones pause for a person to check.'
  },
  {
    ask: 'What does the AI decide on its own?',
    answer:
      'It reads messages and documents and writes drafts. Totals, scores and approvals follow fixed rules you can check.'
  },
  {
    ask: 'Can I see a build working, not just a screenshot?',
    answer:
      'Yes. Each project on this site shows the workflow and how it handles problems, and several have a demo you can try.'
  },
  {
    ask: 'What will I have when you leave?',
    answer: 'The workflow, written instructions for each part and how to recover it, and a recorded walkthrough.'
  }
]

export const HIRE_NOT_NEEDED = [
  {
    title: 'You only need two apps to talk',
    body: 'If a form just has to add a contact and post a message, your team can probably set that up in Zapier in an afternoon.'
  },
  {
    title: 'The process changes every week',
    body: 'Automating it now means rebuilding it next month. Settle how the work should run first, then automate it.'
  },
  {
    title: 'It rarely happens',
    body: 'A task that takes ten minutes once a month will not pay back the cost of building and looking after a workflow.'
  }
]

export const HIRE_FAQS = [
  {
    question: 'What does an AI automation specialist do?',
    answer:
      'An AI automation specialist connects the tools a business already uses so that repeated work runs without someone doing it by hand. That means mapping the process, building the workflow on a platform such as n8n, Zapier or Make, adding AI where messages or documents need reading, testing it on real data and handing it over with instructions.'
  },
  {
    question: 'How much does it cost to hire you?',
    answer:
      'You pay a fixed price per project, not an hourly rate. The first 30-minute call is free, and you get the full price in writing before any work starts. If you would like a plan first, the one-week Automation Audit is also a fixed fee.'
  },
  {
    question: 'Are you a freelancer or an agency?',
    answer:
      'A freelancer. The person on the first call is the person who maps your process, builds the workflow and hands it over.'
  },
  {
    question: 'You are in the Philippines. How does that work with my time zone?',
    answer:
      'I work remotely with clients across time zones. You pick a call slot from the calendar on this site, and day-to-day updates come in writing on the channel you already use, so nobody has to be awake at the same hour.'
  },
  {
    question: 'Do I need to have n8n, Zapier or Make already?',
    answer:
      'No. I recommend one after looking at your tools, how much work runs through the process and who will look after it. If your team already uses one of them, that counts in its favour.'
  },
  {
    question: 'How soon could it be running?',
    answer:
      'A focused workflow usually takes one to four weeks once the process is clear and I have the access I need. The one-week audit is optional, so you can go straight to a build.'
  }
]
