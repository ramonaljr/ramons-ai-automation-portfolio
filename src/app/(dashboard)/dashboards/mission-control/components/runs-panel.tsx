'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'

import { RefreshCw } from 'lucide-react'

import { runDurationSeconds, runTotals, type RunRow } from '@/lib/mission-control/runs'
import { formatStamp } from '@/lib/mission-control/time'
import { getSupabase } from '@/lib/supabase'

import './tools-runs.css'

async function authHeaders(): Promise<Record<string, string>> {
  const session = await getSupabase()?.auth.getSession()
  const token = session?.data.session?.access_token

  return token ? { Authorization: `Bearer ${token}` } : {}
}

const statusLabel: Record<RunRow['status'], string> = {
  leased: 'Starting',
  running: 'Running',
  submitted: 'Done',
  blocked: 'Blocked',
  expired: 'Timed out',
  superseded: 'Replaced'
}

function usd(value: number | null) {
  if (value === null) return '–'

  return value < 0.01 && value > 0 ? '<$0.01' : `$${value.toFixed(2)}`
}

function duration(run: RunRow) {
  const seconds = runDurationSeconds(run)

  if (seconds === null) return '–'

  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}

export function RunsPanel() {
  const [runs, setRuns] = useState<RunRow[]>([])
  const [available, setAvailable] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)

    try {
      const response = await fetch('/api/mission-control/runs?limit=100', {
        headers: await authHeaders(),
        cache: 'no-store'
      })

      const data = await response.json()

      if (!response.ok) throw new Error(data.error || 'Runs are unavailable.')
      setRuns(data.runs)
      setAvailable(Boolean(data.available))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Runs are unavailable.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads on mount; state changes once the request answers
    void load()
  }, [load])

  const totals = useMemo(() => runTotals(runs), [runs])

  return (
    <section className='mc-runs' aria-label='Runs'>
      <div className='mc-runs-totals'>
        <div>
          <strong>{totals.runs}</strong>
          <span>runs</span>
        </div>
        <div>
          <strong>{totals.tokens.toLocaleString()}</strong>
          <span>tokens</span>
        </div>
        <div>
          <strong>{usd(totals.costUsd)}</strong>
          <span>{totals.costMissing ? `USD, ${totals.costMissing} without a price` : 'USD'}</span>
        </div>
        <div>
          <strong>{totals.running}</strong>
          <span>running now</span>
        </div>
        <button type='button' className='mc-btn-ghost' disabled={loading} onClick={() => void load()}>
          <RefreshCw size={14} aria-hidden='true' /> Refresh
        </button>
      </div>
      {!available && <p className='mc-note'>Run history is not set up in the database yet.</p>}
      {error && <p className='mc-tools-error'>{error}</p>}
      {available && runs.length === 0 && !loading && <p className='mc-note'>No Hermes runs yet.</p>}
      {runs.length > 0 && (
        <div className='mc-runs-table-wrap'>
          <table className='mc-runs-table'>
            <thead>
              <tr>
                <th>Started</th>
                <th>Mission and step</th>
                <th>Agent</th>
                <th>Status</th>
                <th>Time</th>
                <th>Tokens</th>
                <th>USD</th>
              </tr>
            </thead>
            <tbody>
              {runs.map(run => (
                <tr key={run.id}>
                  <td>{formatStamp(run.startedAt)}</td>
                  <td>
                    <span className='mc-runs-mission'>{run.missionTitle}</span>
                    <span className='mc-runs-step'>
                      {run.purpose === 'review' ? 'Review: ' : ''}
                      {run.stepTitle}
                    </span>
                  </td>
                  <td>
                    {run.profile}
                    {run.model && <span className='mc-runs-step'>{run.model}</span>}
                  </td>
                  <td>
                    <span className={`mc-runs-status is-${run.status}`}>{statusLabel[run.status]}</span>
                  </td>
                  <td>{duration(run)}</td>
                  <td>{run.tokensTotal === null ? '–' : run.tokensTotal.toLocaleString()}</td>
                  <td>{usd(run.costUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
