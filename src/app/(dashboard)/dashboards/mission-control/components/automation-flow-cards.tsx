'use client'

import { useState } from 'react'

import { Check, Copy } from 'lucide-react'

import { connectorLight } from '@/lib/mission-control/connector-light'

import { useMissionControl } from '../mission-control-context'
import { emitMcToast } from './tokari-ui'

export function AutomationFlowCards({
  onViewRuns,
  layout = 'grid'
}: {
  onViewRuns?: () => void
  layout?: 'grid' | 'list'
}) {
  const { actionsInbox } = useMissionControl()
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const connectors = actionsInbox?.connectors ?? []

  async function copyWebhook(actionType: string, webhook: string) {
    const fullUrl =
      webhook.startsWith('http://') || webhook.startsWith('https://')
        ? webhook
        : typeof window !== 'undefined'
          ? `${window.location.origin}${webhook.startsWith('/') ? webhook : `/${webhook}`}`
          : webhook

    try {
      await navigator.clipboard.writeText(fullUrl)
      setCopiedKey(actionType)
      emitMcToast(`Copied webhook URL (${fullUrl}).`, 'ok')
      setTimeout(() => setCopiedKey(current => (current === actionType ? null : current)), 1800)
    } catch {
      emitMcToast('Clipboard unavailable in this browser context.', 'warn')
    }
  }

  return (
    <div className={layout === 'grid' ? 'mc-flow-cards-grid' : 'mc-connectors-modal-list'}>
      {connectors.map(connector => {
        const copied = copiedKey === connector.actionType

        const matchingActions = (actionsInbox?.actions ?? []).filter(
          a => (a.action_type || 'clickup_kickoff') === connector.actionType
        )

        const lastAction = matchingActions[0]

        return (
          <div key={connector.actionType} className='mc-flow-card'>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong>{connector.app}</strong>
                  <span
                    className='mc-pill'
                    data-tone={connectorLight(connector).tone}
                    title={connectorLight(connector).hint}
                  >
                    {connectorLight(connector).label}
                  </span>
                </div>
                <small style={{ color: 'var(--mc-muted)', fontSize: '0.75rem' }}>
                  {matchingActions.length} run{matchingActions.length === 1 ? '' : 's'}
                  {lastAction?.status ? ` · latest: ${lastAction.status.replaceAll('_', ' ')}` : ''}
                </small>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type='button'
                  className='mc-btn-ghost'
                  onClick={() => void copyWebhook(connector.actionType, connector.webhook)}
                >
                  {copied ? <Check size={14} aria-hidden='true' /> : <Copy size={14} aria-hidden='true' />}
                  <span>{copied ? 'Copied' : 'Copy webhook'}</span>
                </button>
                {onViewRuns && (
                  <button type='button' className='mc-btn-ghost' onClick={onViewRuns}>
                    View runs
                  </button>
                )}
              </div>
            </div>

            <div className='mc-flow-steps'>
              <div className='mc-flow-step'>
                <span>
                  <strong style={{ color: 'var(--mc-muted)', marginRight: 6 }}>When</strong> Agent stages{' '}
                  {connector.label}
                </span>
                <span style={{ color: 'var(--mc-muted)', fontSize: '0.75rem' }}>Mission payload</span>
              </div>
              <div className='mc-flow-step'>
                <span>
                  <strong style={{ color: 'var(--mc-muted)', marginRight: 6 }}>Then</strong> Owner approves
                  pre-flight gate
                </span>
                <span style={{ color: 'var(--mc-muted)', fontSize: '0.75rem' }}>Single-use token</span>
              </div>
              <div className='mc-flow-step'>
                <span>
                  <strong style={{ color: 'var(--mc-muted)', marginRight: 6 }}>Then</strong> Dispatch to{' '}
                  {connector.app} &amp; verify receipt
                </span>
                <span style={{ color: 'var(--mc-muted)', fontSize: '0.75rem' }}>Read-back check</span>
              </div>
            </div>
          </div>
        )
      })}
      {!connectors.length && <p className='mc-note'>No connector metadata loaded yet.</p>}
    </div>
  )
}
