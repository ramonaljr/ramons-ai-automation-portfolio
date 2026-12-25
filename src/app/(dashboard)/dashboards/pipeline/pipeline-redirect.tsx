'use client'

import { useEffect } from 'react'

const VALID_SUBTABS = new Set(['leads', 'outreach', 'pipeline', 'clients', 'scorecard', 'upwork'])

export function PipelineRedirect() {
  useEffect(() => {
    const raw = window.location.hash.replace(/^#/, '').trim().toLowerCase()
    const subtab = raw.startsWith('pipeline:') ? raw.slice('pipeline:'.length) : raw

    const target = VALID_SUBTABS.has(subtab)
      ? `/dashboards/mission-control#pipeline:${subtab}`
      : '/dashboards/mission-control#pipeline'

    window.location.replace(target)
  }, [])

  return (
    <main style={{ padding: '48px 24px', fontFamily: 'system-ui, sans-serif', textAlign: 'center' }}>
      <p>
        Leads &amp; Pipeline has moved into Mission Control.{' '}
        <a href='/dashboards/mission-control#pipeline'>Open Mission Control</a>
      </p>
    </main>
  )
}
