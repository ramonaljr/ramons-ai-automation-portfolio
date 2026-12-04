'use client'

import { useEffect, useRef, useState } from 'react'

import { getSupabase } from '@/lib/supabase'

const statusCopy = {
  pending: 'Awaiting approval',
  dispatching: 'Checking delivery',
  verified: 'Verified in ClickUp',
  needs_review: 'Needs verification',
  rejected: 'Rejected'
} as const

type KickoffState = { enabled: boolean; status: keyof typeof statusCopy; taskUrl?: string }
type Decision = 'approve' | 'reject' | 'reconcile'

async function requestKickoff(decision?: Decision): Promise<{ state: KickoffState; failed: boolean }> {
  const session = await getSupabase()?.auth.getSession()
  const token = session?.data.session?.access_token

  if (!token) throw new Error('Sign-in required')

  const response = await fetch('/api/mission-control/kickoff', {
    method: decision ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(decision ? { 'Content-Type': 'application/json' } : {})
    },
    body: decision ? JSON.stringify({ decision }) : undefined,
    cache: 'no-store'
  })

  const data: unknown = await response.json()

  if (!response.ok) {
    const detail =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : 'The approval service is unavailable.'

    throw new Error(detail)
  }

  if (
    !data ||
    typeof data !== 'object' ||
    !('enabled' in data) ||
    typeof data.enabled !== 'boolean' ||
    !('status' in data) ||
    typeof data.status !== 'string' ||
    !Object.prototype.hasOwnProperty.call(statusCopy, data.status)
  )
    throw new Error('Approval state unavailable')

  const taskUrl =
    'taskUrl' in data &&
    typeof data.taskUrl === 'string' &&
    /^https:\/\/app\.clickup\.com\/t\/[A-Za-z0-9_-]+$/.test(data.taskUrl)
      ? data.taskUrl
      : undefined

  return {
    state: { enabled: data.enabled, status: data.status as KickoffState['status'], taskUrl },
    failed: !response.ok
  }
}

export function KickoffApproval() {
  const [state, setState] = useState<KickoffState | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(true)
  const inFlight = useRef(false)

  useEffect(() => {
    let mounted = true

    void requestKickoff()
      .then(({ state: next, failed }) => {
        if (!mounted) return
        setState(next)
        if (failed) setMessage('Approval status could not be loaded.')
      })
      .catch(() => {
        if (mounted) setMessage('Approval status could not be loaded.')
      })
      .finally(() => {
        if (mounted) setBusy(false)
      })

    return () => {
      mounted = false
    }
  }, [])

  async function submit(decision?: Decision) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setMessage('')

    try {
      const { state: next, failed } = await requestKickoff(decision)

      setState(next)
      if (failed) setMessage('The request could not be completed. Check the saved status before taking another action.')
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Refresh the saved status before taking another action.')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return (
    <section className='mc-panel mc-list-panel' aria-busy={busy}>
      <div className='mc-panel-heading'>
        <div>
          <span>LIVE CLICKUP ACTION</span>
          <h3>Approve the sample kickoff</h3>
        </div>
        <span className='mc-count'>
          {state ? (state.enabled ? statusCopy[state.status] : 'Disabled') : busy ? 'Loading' : 'Unavailable'}
        </span>
      </div>
      <p className='mc-note'>Approval creates a real ClickUp task with fictional kickoff data.</p>
      <div className='mc-approval-payload'>
        <b>Destination</b>
        <span>ClickUp · Client Delivery / Kickoffs</span>
        <b>Task</b>
        <span>Mission Control sample kickoff</span>
        <b>Checklist</b>
        <span>Confirm scope · Prepare kickoff · Review billing milestones</span>
      </div>
      {state?.enabled === false && <p className='mc-note'>ClickUp dispatch is disabled.</p>}
      {state?.status === 'verified' && state.taskUrl && (
        <p className='mc-note'>
          <a href={state.taskUrl} target='_blank' rel='noreferrer'>
            Open the verified task in ClickUp
          </a>
        </p>
      )}
      {(state?.status === 'needs_review' || state?.status === 'dispatching') && (
        <p className='mc-note'>Check ClickUp for the existing task. This check only reads the List.</p>
      )}
      {message && (
        <p className='mc-note' role='status'>
          {message}
        </p>
      )}
      <div className='mc-actions'>
        {state?.enabled && state.status === 'pending' && (
          <>
            <button type='button' disabled={busy} onClick={() => void submit('approve')}>
              Create sample task in ClickUp
            </button>
            <button type='button' disabled={busy} onClick={() => void submit('reject')}>
              Reject kickoff
            </button>
          </>
        )}
        {state?.enabled && (state.status === 'needs_review' || state.status === 'dispatching') && (
          <button type='button' disabled={busy} onClick={() => void submit('reconcile')}>
            Check ClickUp result
          </button>
        )}
        <button type='button' disabled={busy} onClick={() => void submit()}>
          Refresh status
        </button>
      </div>
    </section>
  )
}
