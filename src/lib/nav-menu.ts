/**
 * What the site header links to. Kept apart from `portfolio.ts` so the header,
 * which loads on every page, does not pull the full service copy with it.
 * `tests/nav-menu.test.mjs` checks the service and article names against the
 * real ones.
 */

export type NavIcon =
  | 'workflow'
  | 'website'
  | 'agents'
  | 'person'
  | 'career'
  | 'steps'
  | 'question'
  | 'leads'
  | 'finance'
  | 'process'
  | 'documents'
  | 'apps'
  | 'voice'

export type NavItem = {
  title: string
  description: string

  /** A page, or a landing-page section as a bare hash. */
  href: string
  icon?: NavIcon

  /** Small label after the title. */
  badge?: string
  image?: string
}

export type NavEntry = {
  label: string

  /** Its own page, when it has one; otherwise the link goes to `hash`. */
  href?: string

  /** The landing section that lights the link while it is being read. */
  hash?: string

  /** Other pages that belong to this link. */
  owns?: string[]
  menu?: { layout: 'work' | 'list' | 'grid' | 'articles'; items: NavItem[]; more?: { label: string; href: string } }
}

export const NAV_ENTRIES: NavEntry[] = [
  { label: 'Home', hash: '#top' },
  {
    label: 'Portfolio',
    hash: '#portfolio',
    owns: ['/case-study', '/demos', '/agent-demo', '/accounting-demo', '/clinic-demo'],
    menu: {
      layout: 'work',
      items: [
        {
          title: 'AI Automation',
          description: 'Working systems built in n8n, Zapier and Make.',
          href: '#work-automation',
          icon: 'workflow',
          image: '/images/workflows/ai-invoice-processing-approval-card.svg'
        },
        {
          title: 'Custom Web Development + CRM',
          description: 'Ten sample websites, each with a lead funnel and CRM.',
          href: '#work-websites',
          icon: 'website',
          image: '/images/demos/hotel.webp'
        },
        {
          title: 'Multi-AI Agentic and Workflow System',
          description: 'Several AI agents working together on one job.',
          href: '#work-agents',
          icon: 'agents'
        }
      ]
    }
  },
  {
    label: 'About',
    hash: '#about',
    menu: {
      layout: 'list',
      items: [
        { title: 'About me', description: 'Who you would be working with.', href: '#about', icon: 'person' },
        { title: 'Career history', description: 'Finance and accounting roles.', href: '#experience', icon: 'career' },
        { title: 'How I work', description: 'From the first call to handover.', href: '#process', icon: 'steps' },
        { title: 'Common questions', description: 'Cost, timing and ownership.', href: '#faq', icon: 'question' }
      ]
    }
  },
  {
    label: 'Services',
    href: '/services',
    hash: '#services',
    menu: {
      layout: 'grid',
      items: [
        {
          title: 'Workflow Automation',
          description: 'Connected apps that run on their own.',
          href: '/services/n8n-ai-agents',
          icon: 'workflow'
        },
        {
          title: 'Lead & CRM Automation',
          description: 'Every enquiry answered and followed up.',
          href: '/services/lead-crm-automation',
          icon: 'leads'
        },
        {
          title: 'Finance & Accounting Automation',
          description: 'Invoices, approvals and reminders.',
          href: '/services/finance-automation',
          icon: 'finance'
        },
        {
          title: 'Business Process Automation',
          description: 'Routine office work, step by step.',
          href: '/services/business-process-automation',
          icon: 'process'
        },
        {
          title: 'AI Document Assistants',
          description: 'Answers taken from your own files.',
          href: '/services/llm-rag-integrations',
          icon: 'documents'
        },
        {
          title: 'App & API Integrations',
          description: 'Your tools kept in step.',
          href: '/services/saas-api-integrations',
          icon: 'apps'
        },
        {
          title: 'AI Voice & Chat Agents',
          description: 'Calls and chats answered at any hour.',
          href: '/services/ai-voice-agents',
          icon: 'voice'
        }
      ],
      more: { label: 'See all services', href: '/services' }
    }
  },
  {
    label: 'Blog',
    href: '/blog',
    menu: {
      layout: 'articles',
      items: [
        {
          title: 'n8n, Zapier or Make: how I actually choose',
          description: 'Platforms',
          href: '/blog/n8n-zapier-or-make'
        },
        {
          title: 'Invoice approval you can audit',
          description: 'Finance',
          href: '/blog/invoice-approval-automation-n8n'
        },
        {
          title: 'What an AI phone agent needs before it books real appointments',
          description: 'Voice AI',
          href: '/blog/ai-voice-agent-appointment-booking'
        }
      ],
      more: { label: 'Read all articles', href: '/blog' }
    }
  },
  { label: 'Contact', hash: '#contact' }
]
