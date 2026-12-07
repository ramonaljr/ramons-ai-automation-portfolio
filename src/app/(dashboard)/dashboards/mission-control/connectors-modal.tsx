'use client'

import { useEffect, useRef, useState } from 'react'

import { Check, Copy, Plug, X } from 'lucide-react'

import { useMissionControl } from './mission-control-context'

export function ConnectorsModal({
  open,
  onClose,
  onOpenSettings
}: {
  open: boolean
  onClose: () => void
  onOpenSettings: () => void
}) {
  const { actionsInbox } = useMissionControl()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current

    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    else if (!open && dialog.open) dialog.close()
  }, [open])

  const connectors = actionsInbox?.connectors ?? []
  const enabledCount = connectors.filter(c => c.enabled).length

  async function copyWebhook(actionType: string, webhook: string) {
    try {
      await navigator.clipboard.writeText(webhook)
      setCopiedKey(actionType)
      setTimeout(() => setCopiedKey(current => (current === actionType ? null : current)), 1800)
    } catch {
      /* Clipboard unavailable in this context. */
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className='mc-modal mc-connectors-modal'
      aria-labelledby='mc-connectors-modal-title'
      onClose={onClose}
      onClick={e => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className='mc-modal-body'>
        <button type='button' className='mc-modal-close' aria-label='Close connectors modal' onClick={onClose}>
          <X size={18} />
        </button>
        <span className='mc-eyebrow'>N8N MULTI-APP CONNECTORS</span>
        <h2 id='mc-connectors-modal-title'>
          <Plug size={18} aria-hidden='true' /> Connected Apps ({enabledCount}/{connectors.length})
        </h2>
        <p className='mc-note'>
          Every outbound app action requires owner approval, a single-use claim token, and a verified read-back receipt.
        </p>

        <div className='mc-connectors-modal-list'>
          {connectors.map(connector => {
            const copied = copiedKey === connector.actionType

            const matchingActions = (actionsInbox?.actions ?? []).filter(
              a => (a.action_type || 'clickup_kickoff') === connector.actionType
            )

            const lastAction = matchingActions[0]

            return (
              <div key={connector.actionType} className='mc-flow-card'>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong>{connector.app}</strong>
                      <span className='mc-pill' data-tone={connector.enabled ? 'ok' : 'neutral'}>
                        {connector.enabled ? 'On' : 'Paused'}
                      </span>
                    </div>
                    <small style={{ color: 'var(--mc-muted)', fontSize: '0.76rem' }}>
                      {matchingActions.length} run{matchingActions.length === 1 ? '' : 's'}
                      {lastAction?.status
                        ? ` · latest: ${lastAction.status.replaceAll('_', ' ')}`
                        : ''}
                    </small>
                  </div>
                  <button
                    type='button'
                    className='mc-btn-ghost'
                    onClick={() => void copyWebhook(connector.actionType, connector.webhook)}
                  >
                    {copied ? <Check size={14} aria-hidden='true' /> : <Copy size={14} aria-hidden='true' />}
                    <span>{copied ? 'Copied' : 'Copy webhook'}</span>
                  </button>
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

        <div className='mc-connectors-modal-foot'>
          <button
            type='button'
            className='mc-btn-secondary'
            onClick={() => {
              onClose()
              onOpenSettings()
            }}
          >
            Open Settings
          </button>
          <button type='button' className='mc-btn-primary' onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </dialog>
  )
}
