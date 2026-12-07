'use client'

import { useEffect, useState } from 'react'

import { FileEdit, Mail, ShieldAlert, Trash2 } from 'lucide-react'

type TrustMode = 'ask' | 'risky' | 'auto'

const TRUST_POLICIES: {
  id: string
  title: string
  detail: string
  sensitive: boolean
  icon: typeof Mail
  defaultMode: TrustMode
}[] = [
  { id: 'email', title: 'Send email & Slack', detail: 'Gmail drafts and Slack executive briefs', sensitive: false, icon: Mail, defaultMode: 'ask' },
  { id: 'spend', title: 'Invoices & spend', detail: 'QuickBooks & Stripe invoice dispatches', sensitive: true, icon: ShieldAlert, defaultMode: 'ask' },
  { id: 'docs', title: 'Edit docs & CRM', detail: 'Google Drive, Sheets & Airtable CRM updates', sensitive: false, icon: FileEdit, defaultMode: 'risky' },
  { id: 'contracts', title: 'Contracts & deletes', detail: 'PandaDoc e-sign & destructive actions', sensitive: true, icon: Trash2, defaultMode: 'ask' }
]

const MODEL_CARDS = [
  {
    id: 'openrouter/free',
    name: 'OpenRouter Free',
    provider: 'OpenRouter · Primary',
    context: '128K',
    inputPrice: '$0',
    outputPrice: '$0',
    speed: 4,
    speedLabel: 'Fast',
    tags: ['Zero cost', 'Primary Hermes', 'All 12 profiles']
  },
  {
    id: 'claude-sonnet',
    name: 'Claude Sonnet',
    provider: 'Anthropic · Balanced',
    context: '200K',
    inputPrice: '$3',
    outputPrice: '$15',
    speed: 4,
    speedLabel: 'Fast',
    tags: ['Coding', 'Agents', 'Long docs']
  },
  {
    id: 'gemini-4',
    name: 'Gemini 4',
    provider: 'Google · Reasoning',
    context: '1M',
    inputPrice: '$1.25',
    outputPrice: '$5',
    speed: 5,
    speedLabel: 'Fastest',
    tags: ['Parallelism', 'Vision', 'Tool use']
  },
  {
    id: 'gpt-6-luna',
    name: 'GPT-6 Luna',
    provider: 'OpenAI · Fallback',
    context: '200K',
    inputPrice: '$2.50',
    outputPrice: '$10',
    speed: 3,
    speedLabel: 'Balanced',
    tags: ['Structured JSON', 'Extraction']
  }
]

export function TrustAndModels() {
  const [modes, setModes] = useState<Record<string, TrustMode>>(() =>
    Object.fromEntries(TRUST_POLICIES.map(p => [p.id, p.defaultMode]))
  )

  const [selectedModel, setSelectedModel] = useState('openrouter/free')
  const [compareOpen, setCompareOpen] = useState(false)

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('mc-trust-modes')

      if (saved) {
        const parsed = JSON.parse(saved) as Record<string, TrustMode>

        window.setTimeout(() => setModes(prev => ({ ...prev, ...parsed })), 0)
      }
    } catch {
      /* ignore */
    }
  }, [])

  function updateMode(id: string, mode: TrustMode) {
    setModes(prev => {
      const next = { ...prev, [id]: mode }

      try {
        window.localStorage.setItem('mc-trust-modes', JSON.stringify(next))
      } catch {
        /* ignore */
      }

      return next
    })
  }

  const askCount = Object.values(modes).filter(m => m !== 'auto').length

  return (
    <div style={{ display: 'grid', gap: 18, marginTop: 18 }}>
      <section aria-label='Agent trust policy matrix'>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
          <h4 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 650 }}>What Hermes can do alone</h4>
          <span style={{ fontSize: '0.78rem', color: 'var(--mc-muted)' }}>
            Hermes will ask before {askCount} of {TRUST_POLICIES.length} actions
          </span>
        </div>
        <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--mc-secondary)' }}>
          Preference profile (server-side connector gates remain enforced for outbound dispatches).
        </p>

        <div className='mc-trust-matrix'>
          {TRUST_POLICIES.map(policy => {
            const Icon = policy.icon
            const current = modes[policy.id] ?? policy.defaultMode

            return (
              <div key={policy.id} className='mc-trust-row'>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <Icon size={16} aria-hidden='true' />
                  <div>
                    <strong style={{ display: 'block', fontSize: '0.86rem' }}>{policy.title}</strong>
                    <span style={{ fontSize: '0.75rem', color: 'var(--mc-muted)' }}>{policy.detail}</span>
                  </div>
                </div>
                <div className='mc-trust-seg' role='group' aria-label={policy.title}>
                  <button type='button' aria-pressed={current === 'ask'} onClick={() => updateMode(policy.id, 'ask')}>
                    Ask every time
                  </button>
                  <button type='button' aria-pressed={current === 'risky'} onClick={() => updateMode(policy.id, 'risky')}>
                    Ask when risky
                  </button>
                  <button type='button' aria-pressed={current === 'auto'} onClick={() => updateMode(policy.id, 'auto')}>
                    Just do it
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </section>

      <section aria-label='Model selection and comparison'>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div>
            <h4 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 650 }}>Runtime Model Profiles</h4>
            <span style={{ fontSize: '0.76rem', color: 'var(--mc-muted)' }}>Active primary: {selectedModel}</span>
          </div>
          <button type='button' className='mc-btn-ghost' onClick={() => setCompareOpen(v => !v)}>
            {compareOpen ? 'Hide compare' : 'Compare models'}
          </button>
        </div>

        <div className='mc-model-cards-grid'>
          {MODEL_CARDS.map(model => (
            <button
              key={model.id}
              type='button'
              className='mc-model-card'
              data-selected={selectedModel === model.id ? 'true' : undefined}
              onClick={() => setSelectedModel(model.id)}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontSize: '0.9rem' }}>{model.name}</strong>
                <span className='mc-pill mc-pill-subtle'>{model.context}</span>
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--mc-muted)' }}>{model.provider}</span>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.78rem' }}>
                <span>In {model.inputPrice} · Out {model.outputPrice}</span>
                <span className='mc-speed-dots' title={model.speedLabel} aria-label={`Speed ${model.speedLabel}`}>
                  {[1, 2, 3, 4, 5].map(dot => (
                    <i key={dot} data-lit={dot <= model.speed ? 'true' : undefined} />
                  ))}
                </span>
              </div>
            </button>
          ))}
        </div>

        {compareOpen && (
          <div style={{ marginTop: 10, overflowX: 'auto', border: '1px solid var(--mc-line)', borderRadius: 12, padding: 10 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
              <thead>
                <tr style={{ textAlign: 'left', color: 'var(--mc-muted)', borderBottom: '1px solid var(--mc-line)' }}>
                  <th style={{ padding: '6px 8px' }}>Model</th>
                  <th style={{ padding: '6px 8px' }}>Context</th>
                  <th style={{ padding: '6px 8px' }}>Input/1M</th>
                  <th style={{ padding: '6px 8px' }}>Output/1M</th>
                  <th style={{ padding: '6px 8px' }}>Best for</th>
                </tr>
              </thead>
              <tbody>
                {MODEL_CARDS.map(m => (
                  <tr key={m.id} style={{ borderBottom: '1px solid var(--mc-line)' }}>
                    <td style={{ padding: '6px 8px', fontWeight: 650 }}>{m.name}</td>
                    <td style={{ padding: '6px 8px' }}>{m.context}</td>
                    <td style={{ padding: '6px 8px' }}>{m.inputPrice}</td>
                    <td style={{ padding: '6px 8px' }}>{m.outputPrice}</td>
                    <td style={{ padding: '6px 8px', color: 'var(--mc-secondary)' }}>{m.tags.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
