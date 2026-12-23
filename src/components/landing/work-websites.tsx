'use client'

import { DemoCard } from '@/components/landing/demos-showcase'
import { usePrefersReducedMotion } from '@/components/landing/motion'
import { DEMO_TIERS, SAMPLE_DEMOS } from '@/lib/sample-demos'

/** The sample websites, as the Project section's second tab. Loaded when that tab is first wanted. */
export function WorkWebsites() {
  const reduced = usePrefersReducedMotion()

  return (
    <>
      <div className='wk-tab-head'>
        <p className='work-lab-note'>
          Every website below is a concept build for a made-up business. Each one comes as a Basic site, a Premium site,
          and a lead funnel with a CRM view.
        </p>
        <a href='/demos' className='work-filter'>
          Compare the versions
        </a>
      </div>

      <div className='mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3 lg:gap-7'>
        {SAMPLE_DEMOS.map((demo, index) => (
          <DemoCard key={demo.id} demo={demo} tier={DEMO_TIERS[0]} isLead={index === 0} reduced={reduced} />
        ))}
      </div>
    </>
  )
}
