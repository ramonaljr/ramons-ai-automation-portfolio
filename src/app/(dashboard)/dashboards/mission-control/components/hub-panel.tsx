'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { Send, Square } from 'lucide-react'

import { buildBrain, runBrain } from '@/lib/mission-control/brain'
import {
  HUB_PROMPT_MAX,
  type EngineState,
  type EngineUsage,
  type RunEvent,
  type RunView
} from '@/lib/mission-control/engine'
import { describeHubOutput } from '@/lib/mission-control/hub-output'
import { missionAssignees } from '@/lib/mission-control/missions'
import { formatClock } from '@/lib/mission-control/time'
import { getSupabase } from '@/lib/supabase'

import { useMemories } from './use-memories'

import './hub-panel.css'

type HubSnapshot = { engine: EngineState; usage: EngineUsage; runs: RunView[] }

const stateLabel: Record<EngineState, string> = {
  ready: 'Hermes ready',
  paused: 'Hermes paused',
  offline: 'Hermes offline',
  not_configured: 'Hermes not set up'
}

const stateNote: Record<EngineState, string> = {
  ready: 'Questions go to Hermes now.',
  paused: 'Questions wait until you turn on "Accept new leases" in Settings.',
  offline: 'The worker on your server is not checking in, so questions wait in the queue until it is back.',
  not_configured: 'The Hermes worker has not been set up yet.'
}

const departmentFor = (profile: string) => missionAssignees.find(a => a.id === profile)?.department ?? profile

function StepOutput({ output, status, done }: { output: string | null | undefined; status: string; done: boolean }) {
  const view = describeHubOutput(output)

  if (!view) {
    if (status === 'blocked') return <em>Hermes answered in a form Mission Control couldn&apos;t read. Ask again in other words.</em>

    return done ? null : <em>Waiting for Hermes...</em>
  }

  if (view.kind === 'text') return <p className='mc-hub-answer'>{view.text}</p>

  return (
    <div className='mc-hub-plan'>
      <p>
        {view.valid
          ? `Proposed plan, ${view.steps.length} step${view.steps.length === 1 ? '' : 's'}. Accept or return it under Waiting on you.`
          : 'Proposed plan. Hermes wrote it in a broken format, so it can only be returned, not accepted.'}
      </p>
      <ol>
        {view.steps.map((step, index) => (
          <li key={`${index}-${step.title}`}>
            <strong>{step.title}</strong>
            {step.profile && <span> · {departmentFor(step.profile)}</span>}
            {step.instructions && <small>{step.instructions}</small>}
          </li>
        ))}
      </ol>
    </div>
  )
}

function percent(used: number, limit: number | null): number {
  if (!limit) return 0

  return Math.min(100, Math.round((used / limit) * 100))
}

async function authHeaders(): Promise<Record<string, string>> {
  const session = await getSupabase()?.auth.getSession()
  const token = session?.data.session?.access_token

  return token ? { Authorization: `Bearer ${token}` } : {}
}

/** Reads one server-sent event response; returns the cursor and whether the run finished. */
async function readStream(
  response: Response,
  onRun: (run: RunView) => void,
  signal: AbortSignal
): Promise<{ done: boolean; after: string | null }> {
  const reader = response.body?.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let result: { done: boolean; after: string | null } = { done: false, after: null }

  if (!reader) return result

  while (!signal.aborted) {
    const { value, done } = await reader.read()

    if (done) break
    buffer += decoder.decode(value, { stream: true })

    let split = buffer.indexOf('\n\n')

    while (split !== -1) {
      const chunk = buffer.slice(0, split)

      buffer = buffer.slice(split + 2)
      split = buffer.indexOf('\n\n')

      const event = /^event: (.+)$/m.exec(chunk)?.[1]
      const data = /^data: (.+)$/m.exec(chunk)?.[1]

      if (!event || !data) continue
      const payload = JSON.parse(data)

      if (event === 'run') {
        onRun(payload as RunView)
        result = { ...result, after: (payload as RunView).events.at(-1)?.id ?? result.after }
      }

      if (event === 'end') result = { done: Boolean(payload.done), after: payload.after ?? result.after }
      if (event === 'error') throw new Error(payload.error)
    }
  }

  return result
}

export function HubPanel() {
  const [snapshot, setSnapshot] = useState<HubSnapshot | null>(null)
  const [loadError, setLoadError] = useState('')
  const [prompt, setPrompt] = useState('')
  const [run, setRun] = useState<RunView | null>(null)
  const [events, setEvents] = useState<RunEvent[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const watch = useRef<AbortController | null>(null)
  const { memories } = useMemories(run ? `${run.id}:${run.done}` : '')

  const brain = useMemo(() => {
    if (!run) return null

    return runBrain(buildBrain(memories).notes, { id: run.id, createdAt: run.createdAt, engagementId: null })
  }, [memories, run])

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/mission-control/hub', { cache: 'no-store', headers: await authHeaders() })
      const body = await response.json().catch(() => ({}))

      if (!response.ok) throw new Error(body.error || 'The Hub is unavailable.')
      setSnapshot(body as HubSnapshot)
      setLoadError('')
    } catch (failure) {
      setLoadError(failure instanceof Error ? failure.message : 'The Hub is unavailable.')
    }
  }, [])

  const follow = useCallback(
    async (runId: string) => {
      watch.current?.abort()
      const controller = new AbortController()

      watch.current = controller
      let after: string | null = null

      try {
        for (let round = 0; round < 240 && !controller.signal.aborted; round++) {
          const query = new URLSearchParams({ run: runId, ...(after ? { after } : {}) })

          const response = await fetch(`/api/mission-control/hub/stream?${query}`, {
            cache: 'no-store',
            headers: await authHeaders(),
            signal: controller.signal
          })

          if (!response.ok) throw new Error('The run could not be followed.')

          const result = await readStream(
            response,
            next => {
              setRun(next)
              if (next.events.length) setEvents(current => [...current, ...next.events].slice(-40))
            },
            controller.signal
          )

          after = result.after ?? after
          if (result.done) break
        }

        await load()
      } catch (failure) {
        if (!controller.signal.aborted) {
          setError(failure instanceof Error ? failure.message : 'The run could not be followed.')
        }
      }
    },
    [load]
  )

  useEffect(() => {
    void load()

    return () => watch.current?.abort()
  }, [load])

  const send = async (body: object) => {
    const response = await fetch('/api/mission-control/hub', {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
      body: JSON.stringify(body)
    })

    const result = await response.json().catch(() => ({}))

    if (!response.ok) throw new Error(result.error || 'The Hub is unavailable.')

    return result.run as RunView
  }

  const ask = async (event: { preventDefault(): void }) => {
    event.preventDefault()
    if (!prompt.trim() || busy) return
    setBusy(true)
    setError('')

    try {
      const started = await send({ action: 'ask', prompt })

      setPrompt('')
      setRun(started)
      setEvents([])
      void follow(started.id)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The question could not be sent.')
    } finally {
      setBusy(false)
    }
  }

  const stop = async () => {
    if (!run || busy) return
    setBusy(true)
    setError('')

    try {
      setRun(await send({ action: 'stop', runId: run.id }))
      watch.current?.abort()
      await load()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The run could not be stopped.')
    } finally {
      setBusy(false)
    }
  }

  const open = (item: RunView) => {
    setRun(item)
    setEvents([])
    if (!item.done) void follow(item.id)
  }

  const usage = snapshot?.usage
  const state = snapshot?.engine

  return (
    <section className='mc-hub' aria-label='Ask Hermes'>
      <header className='mc-hub-head'>
        <div>
          <h3>Ask Hermes</h3>
          <p>{state ? stateNote[state] : loadError || 'Checking Hermes...'}</p>
        </div>
        {state && <span className={`mc-hub-state is-${state}`}>{stateLabel[state]}</span>}
      </header>

      {usage && (
        <div className='mc-hub-usage'>
          <div>
            <span>Tokens today</span>
            <strong>
              {usage.tokens.toLocaleString()}
              {usage.dailyTokenBudget ? ` of ${usage.dailyTokenBudget.toLocaleString()}` : ' · no limit set'}
            </strong>
            <i style={{ width: `${percent(usage.tokens, usage.dailyTokenBudget)}%` }} />
          </div>
          <div>
            <span>USD today</span>
            <strong>
              ${usage.costUsd.toFixed(2)}
              {usage.dailyCostBudgetUsd ? ` of $${usage.dailyCostBudgetUsd.toFixed(2)}` : ' · no limit set'}
            </strong>
            <i style={{ width: `${percent(usage.costUsd, usage.dailyCostBudgetUsd)}%` }} />
          </div>
        </div>
      )}

      <form className='mc-hub-form' onSubmit={ask}>
        <textarea
          value={prompt}
          onChange={event => setPrompt(event.target.value)}
          maxLength={HUB_PROMPT_MAX}
          rows={3}
          placeholder='Ask Hermes anything, for example: draft a follow-up for the Acme lead'
          aria-label='Question for Hermes'
          onKeyDown={event => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void ask(event)
          }}
        />
        <div className='mc-hub-actions'>
          <span>{prompt.length.toLocaleString()} / 3,000</span>
          {run && !run.done && (
            <button type='button' className='mc-hub-stop' onClick={stop} disabled={busy}>
              <Square size={14} aria-hidden='true' /> Stop
            </button>
          )}
          <button type='submit' disabled={busy || !prompt.trim()}>
            <Send size={14} aria-hidden='true' /> Ask
          </button>
        </div>
      </form>

      {error && (
        <p className='mc-hub-error' role='alert'>
          {error}
        </p>
      )}

      {run && (
        <article className='mc-hub-run' aria-live='polite'>
          <header>
            <strong>{run.title}</strong>
            <span className={`mc-hub-status is-${run.status}`}>{run.status.replace('_', ' ')}</span>
          </header>
          {run.steps.map(step => (
            <div key={step.id} className='mc-hub-step'>
              <span>
                {step.title} · @{step.assignee} · {step.status.replace('_', ' ')}
              </span>
              <StepOutput output={step.output} status={step.status} done={run.done} />
            </div>
          ))}
          {brain && (
            <details className='mc-hub-brain'>
              <summary>
                Brain: read {brain.read.length} notes before, proposed {brain.written.length} after
              </summary>
              {brain.written.length > 0 && (
                <ul>
                  {brain.written.map(item => (
                    <li key={item.id}>
                      {item.content} <span>({item.status})</span>
                    </li>
                  ))}
                </ul>
              )}
            </details>
          )}
          {events.length > 0 && (
            <ol className='mc-hub-events'>
              {events.map(item => (
                <li key={item.id}>
                  <time>{formatClock(item.at)}</time> {item.actor}: {item.note ?? item.action.replaceAll('_', ' ')}
                </li>
              ))}
            </ol>
          )}
        </article>
      )}

      {snapshot && snapshot.runs.length > 0 && (
        <details className='mc-hub-recent'>
          <summary>Recent questions ({snapshot.runs.length})</summary>
          <ul>
            {snapshot.runs.map(item => (
              <li key={item.id}>
                <button type='button' onClick={() => open(item)}>
                  {item.title}
                </button>
                <span>{item.status.replace('_', ' ')}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
