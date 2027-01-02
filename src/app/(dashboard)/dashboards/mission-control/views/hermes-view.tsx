'use client'

import { AskHermesPanel } from '../components/ask-hermes-panel'
import type { McViewProps } from '../mc-view-types'
import './setup-views.css'

export function HermesView({ onOpenWorkflow }: McViewProps) {
  return (
    <section className='mc-v2-page' aria-label='Ask Hermes'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>AI team</span>
          <h1>Ask Hermes</h1>
          <p>Ask a quick question, or describe an outcome and let Hermes plan the mission.</p>
        </div>
      </header>

      <AskHermesPanel onOpenWorkflow={onOpenWorkflow} />
    </section>
  )
}
