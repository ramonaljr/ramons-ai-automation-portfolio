'use client'

import { useEffect, useRef } from 'react'

import { Plug, X } from 'lucide-react'

import { liveConnectorCount } from '@/lib/mission-control/connector-light'

import { AutomationFlowCards } from './components/automation-flow-cards'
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

  useEffect(() => {
    const dialog = dialogRef.current

    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    else if (!open && dialog.open) dialog.close()
  }, [open])

  const connectors = actionsInbox?.connectors ?? []
  const enabledCount = liveConnectorCount(connectors)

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
          <Plug size={18} aria-hidden='true' /> Live Apps ({enabledCount}/{connectors.length})
        </h2>
        <p className='mc-note'>
          Every outbound app action requires owner approval, a single-use claim token, and a verified read-back receipt.
        </p>

        <AutomationFlowCards layout='list' />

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
