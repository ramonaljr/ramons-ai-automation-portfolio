import type { Metadata } from 'next'

import { ACCOUNTING_DATASET } from '@/components/agent-dashboard/accounting-data'
import { AgentDashboardShell } from '@/components/agent-dashboard/agent-dashboard-shell'
import { breadcrumbLd, graph, pageMetadata, PERSON_ID } from '@/lib/seo'
import { abs, SITE_URL } from '@/lib/site'

const URL = abs('/accounting-demo')

const TITLE = 'Alder & Finch Accounting agent dashboard demo'

const DESCRIPTION =
  'A sample Philippine accounting firm dashboard where 25 roles (10 AI agents and 15 automations) across 6 departments handle Client Onboarding, Bookkeeping & AP/AR, Financial Statements (FS, Notes 1-11 & Draft Audit Report), Taxation & BIR, Period-End Close & BIR (WTax 1601-C/0619-E/1601-EQ/1601-FQ, VAT 2550Q, 3% Percentage Tax 2551Q, ITR 1701Q/1702Q), and AI Tax Consultant advisory under PFRS and BIR rules.'

export const metadata: Metadata = pageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: '/accounting-demo'
})

const jsonLd = graph(
  {
    '@type': 'WebPage',
    '@id': `${URL}#webpage`,
    name: TITLE,
    description: DESCRIPTION,
    url: URL,
    isPartOf: { '@id': `${SITE_URL}#website` },
    about: { '@id': PERSON_ID }
  },
  breadcrumbLd([
    { name: 'Home', url: abs('') },
    { name: TITLE, url: URL }
  ])
)

export default function AccountingDemoPage() {
  return (
    <>
      <AgentDashboardShell dataset={ACCOUNTING_DATASET} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
    </>
  )
}
