import type { Metadata } from 'next'

import { AgentDashboardShell } from '@/components/agent-dashboard/agent-dashboard-shell'
import { CLINIC_DATASET } from '@/components/agent-dashboard/clinic-data'
import { breadcrumbLd, graph, pageMetadata, PERSON_ID } from '@/lib/seo'
import { abs, SITE_URL } from '@/lib/site'

const URL = abs('/clinic-demo')

const TITLE = 'Kalinaw Dental & Aesthetics agent dashboard demo'

const DESCRIPTION =
  'A sample BGC dental and aesthetics clinic dashboard powered by 5-layer Brain & Memory where 20 roles (10 AI agents and 10 automations) handle Patient Intake & Triage, Appointment & Recall, Billing & HMO, Post-Visit Care, and Inventory & Expiry under RA 10173 and clinical safety rules.'

export const metadata: Metadata = pageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: '/clinic-demo'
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

export default function ClinicDemoPage() {
  return (
    <>
      <AgentDashboardShell dataset={CLINIC_DATASET} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
    </>
  )
}
