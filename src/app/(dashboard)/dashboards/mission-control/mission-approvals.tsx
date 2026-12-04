'use client'

import { useCallback, useEffect, useState } from 'react'

import type { MissionAction } from '@/lib/mission-control/actions'
import type { Mission } from '@/lib/mission-control/missions'
import { getSupabase } from '@/lib/supabase'

async function exchange(missionId?: string, body?: object) {
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

  const response = await fetch('/api/mission-control/actions' + (missionId ? '?missionId=' + missionId : ''), {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    headers: { Authorization: 'Bearer ' + (token ?? ''), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  })

  const data = await response.json()

  if (!response.ok) throw new Error(data.error || 'The approval service is unavailable.')

  return data
}

type Inbox = { actions: MissionAction[]; enabled: boolean; destination: string | null }

export function MissionApprovals({ missionId, mission }: { missionId?: string; mission?: Mission }) {
  const [inbox, setInbox] = useState<Inbox | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const [title, setTitle] = useState('')
  const [items, setItems] = useState('')

  const load = useCallback(async () => {
    const data = await exchange(missionId)

    setInbox(data)
    setMessage('')
  }, [missionId])

  useEffect(() => {
    let active = true

    const refresh = () => {
      void exchange(missionId)
        .then(data => {
          if (active) {
            setInbox(data)
            setMessage('')
          }
        })
        .catch(err => {
          if (active) setMessage(err.message)
        })
    }

    setInbox(null)
    refresh()
    window.addEventListener('mc-missions-changed', refresh)
    const timer = window.setInterval(refresh, 30000)

    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('mc-missions-changed', refresh)
    }
  }, [missionId])

  const draft =
    mission?.assignments.find(a => a.key === 'checklist' && a.status === 'accepted')?.artifact?.summary ??
    mission?.assignments.find(a => a.department.toLowerCase().includes('delivery') && a.status === 'accepted')?.artifact
      ?.summary

  useEffect(() => {
    setTitle(mission ? 'Kickoff · ' + mission.title : '')
    setItems(
      draft
        ?.split('\n')
        .filter(Boolean)
        .map(line => line.replace(/^\s*[-*]\s*(?:\[ \])?\s*/, ''))
        .join('\n') || ''
    )
  }, [mission?.id, mission?.title, draft, missionId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function decide(command: string, action?: MissionAction) {
    setBusy(true)
    setMessage('')

    try {
      await exchange(undefined, {
        command,
        missionId: action?.mission_id ?? missionId,
        actionId: action?.id,
        reason: action ? reasons[action.id] : undefined,
        title,
        checklist: items
          .split('\n')
          .map(x => x.trim())
          .filter(Boolean)
      })
      await load()
      window.dispatchEvent(new Event('mc-actions-changed'))
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not save the decision.')
    } finally {
      setBusy(false)
    }
  }

  const latest = inbox?.actions[0]

  const propose =
    missionId &&
    inbox?.destination &&
    (!mission ||
      (mission.lifecycle === 'active' &&
        mission.assignments.some(a => a.key === 'kickoff_receipt' && a.status === 'ready'))) &&
    (!latest || ['expired', 'rejected', 'revision_requested', 'failed'].includes(latest.status))

  return (
    <section className='mc-panel mc-live-section' aria-label='Mission approvals'>
      <h3>{missionId ? 'Kickoff decision' : 'Mission approvals'}</h3>
      {message && (
        <p className='mc-live-alert' role='alert'>
          {message} <button onClick={() => void load().catch(e => setMessage(e.message))}>Refresh</button>
        </p>
      )}
      {inbox && !inbox.enabled && <p className='mc-note'>External dispatch is disabled.</p>}
      {!inbox && !message && <p>Loading decisions…</p>}
      {inbox && !inbox.actions.length && <p className='mc-note'>No proposals recorded.</p>}
      {inbox?.actions.map(action => {
        const expired = new Date(action.expires_at).getTime() <= Date.now()

        return (
          <article key={action.id} className='mc-live-section'>
            <strong>{action.title}</strong>
            <p>
              {action.status.replaceAll('_', ' ')} · Revision {action.revision} · ClickUp list {action.list_id}
            </p>
            {!missionId && <a href={'?mission=' + action.mission_id + '#missions'}>Open mission</a>}
            <ul>
              {action.checklist.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
            {action.reason && <p>{action.reason}</p>}
            {action.task_id && (
              <a
                href={'https://app.clickup.com/t/' + encodeURIComponent(action.task_id)}
                target='_blank'
                rel='noreferrer'
              >
                {action.status === 'verified' ? 'Open verified task' : 'Inspect original task'}
              </a>
            )}
            {action.status === 'pending' && (
              <div className='mc-live-form'>
                <small>Expires {new Date(action.expires_at).toLocaleString()}</small>
                {expired ? (
                  <button disabled={busy} onClick={() => void decide('expire', action)}>
                    Close expired proposal
                  </button>
                ) : (
                  <>
                    <button disabled={busy || !inbox.enabled} onClick={() => void decide('approve', action)}>
                      Approve and create task
                    </button>
                    <label>
                      Reason for revision or rejection
                      <input
                        maxLength={1000}
                        value={reasons[action.id] || ''}
                        onChange={e => setReasons({ ...reasons, [action.id]: e.target.value })}
                      />
                    </label>
                    <div className='mc-actions'>
                      {['revise', 'reject'].map(cmd => (
                        <button
                          key={cmd}
                          disabled={busy || !reasons[action.id]?.trim()}
                          onClick={() => void decide(cmd, action)}
                        >
                          {cmd === 'revise' ? 'Request revision' : 'Reject'}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
            {['dispatching', 'needs_review'].includes(action.status) && (
              <button disabled={busy} onClick={() => void decide('reconcile', action)}>
                Verify existing task
              </button>
            )}
          </article>
        )
      })}
      {propose && (
        <form
          className='mc-live-form'
          onSubmit={e => {
            e.preventDefault()
            void decide('propose')
          }}
        >
          <p>Prepare the exact task for ClickUp list {inbox.destination}.</p>
          <label>
            Task title
            <input required maxLength={180} value={title} onChange={e => setTitle(e.target.value)} />
          </label>
          <label>
            Checklist, one item per line
            <textarea required rows={4} value={items} onChange={e => setItems(e.target.value)} />
          </label>
          <button disabled={busy}>Save proposal for approval</button>
        </form>
      )}
    </section>
  )
}
