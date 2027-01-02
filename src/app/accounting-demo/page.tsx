import type { Metadata } from 'next'

import { ACCOUNTING_DATASET } from '@/components/agent-dashboard/accounting-data'
import { AgentDashboardShell } from '@/components/agent-dashboard/agent-dashboard-shell'
import { breadcrumbLd, graph, pageMetadata, PERSON_ID } from '@/lib/seo'
import { abs, SITE_URL } from '@/lib/site'

const URL = abs('/accounting-demo')

const TITLE = 'Alder & Finch Accounting agent dashboard demo'

const DESCRIPTION =
  'Sample PH accounting firm dashboard: 25 roles across 6 PFRS & BIR departments (1601-C/0619-F/2550Q/2551Q/1702Q) with 5-layer Brain & Memory and CPA review.'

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
