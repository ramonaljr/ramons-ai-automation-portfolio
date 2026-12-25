import type { Metadata } from 'next'

import { AgentDashboardShell } from '@/components/agent-dashboard/agent-dashboard-shell'
import { breadcrumbLd, graph, pageMetadata, PERSON_ID } from '@/lib/seo'
import { abs, SITE_URL } from '@/lib/site'

const URL = abs('/agent-demo')

const TITLE = 'Brightfold Solar agent dashboard demo'

const DESCRIPTION =
  'A sample one-person solar company dashboard where 10 AI agents and 10 automations handle Sales, Operations, Finance, Marketing, and Customer care, and the owner approves every message.'

export const metadata: Metadata = pageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: '/agent-demo'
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

export default function AgentDemoPage() {
  return (
    <>
      <AgentDashboardShell />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
    </>
  )
}
