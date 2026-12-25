import type { Metadata } from 'next'

import { PipelineRedirect } from './pipeline-redirect'

export const metadata: Metadata = { title: 'Leads & Pipeline | Mission Control' }

export default function PipelinePage() {
  return <PipelineRedirect />
}
