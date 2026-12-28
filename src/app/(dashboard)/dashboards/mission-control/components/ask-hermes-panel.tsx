'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'

import {
  AlertCircle,
  ArrowRight,
  Bot,
  Compass,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
  Square
} from 'lucide-react'

import type { EngineState, EngineUsage, RunView } from '@/lib/mission-control/engine'
import { formatStamp } from '@/lib/mission-control/time'
import { getSupabase } from '@/lib/supabase'

import { HUB_POLL_LIMIT_MS, HUB_POLL_MS } from './always-on-format'
import { MarkdownView } from './markdown-view'
import { emitMcToast, McSearchField } from './tokari-ui'

export type AskHermesMode = 'direct_answer' | 'custom_mission'

type ApiHubMode = 'answer' | 'plan'

type HubSnapshot = {
  engine: EngineState
  usage: EngineUsage
  runs: RunView[]
}

type PendingAskPayload = {
  prompt?: string
  mode?: AskHermesMode | ApiHubMode
  autoSubmit?: boolean
}

function normalizeMode(raw: unknown): AskHermesMode {
  if (raw === 'custom_mission' || raw === 'plan') return 'custom_mission'

  return 'direct_answer'
}

function toApiMode(mode: AskHermesMode): ApiHubMode {
  return mode === 'custom_mission' ? 'plan' : 'answer'
}

function statusTone(status: string): 'good' | 'wait' | 'bad' | 'accent' | undefined {
  if (status === 'completed' || status === 'accepted') return 'good'
  if (status === 'in_progress' || status === 'running' || status === 'ready' || status === 'submitted' || status === 'queued')
    return 'wait'
  if (status === 'needs_review' || status === 'canceled' || status === 'blocked' || status === 'failed') return 'bad'

  return 'accent'
}

function engineLabel(state: EngineState): string {
  switch (state) {
    case 'ready':
      return 'Hermes ready'
    case 'paused':
      return 'Hermes paused'
    case 'not_configured':
      return 'Not configured'
    default:
      return 'Hermes offline'
  }
}

function engineTone(state: EngineState): 'good' | 'wait' | 'bad' | undefined {
  if (state === 'ready') return 'good'
  if (state === 'paused') return 'wait'
  if (state === 'offline') return 'bad'

  return undefined
}

function formatRunMode(run: RunView): string {
  return run.steps.length <= 1 ? 'Quick Answer' : 'Mission Plan'
}

function mergeRun(existing: RunView, incoming: RunView): RunView {
  const seen = new Set(existing.events.map(ev => ev.id))
  const nextEvents = [...existing.events]

  for (const ev of incoming.events) {
    if (!seen.has(ev.id)) {
      seen.add(ev.id)
      nextEvents.push(ev)
    }
  }

  return {
    ...incoming,
    events: nextEvents
  }
}

async function getToken(): Promise<string> {
  const session = await getSupabase()?.auth.getSession()

  return session?.data.session?.access_token ?? ''
}

export function AskHermesPanel({
  onOpenWorkflow
}: {
  onOpenWorkflow: (missionId: string) => void
}) {
  const [engine, setEngine] = useState<EngineState>('offline')
  const [usage, setUsage] = useState<EngineUsage | null>(null)
  const [runs, setRuns] = useState<RunView[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [search, setSearch] = useState('')

  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)
  const [activeRun, setActiveRun] = useState<RunView | null>(null)
  const [streaming, setStreaming] = useState(false)
  const [streamError, setStreamError] = useState('')
  const [queuedInfo, setQueuedInfo] = useState<{ inboxId: string; notBefore: string | null } | null>(null)

  const [prompt, setPrompt] = useState('')
  const [mode, setMode] = useState<AskHermesMode>('direct_answer')
  const [submitting, setSubmitting] = useState(false)
  const [stopping, setStopping] = useState(false)

  const streamAbortRef = useRef<AbortController | null>(null)
  const loadAbortRef = useRef<AbortController | null>(null)
  const pollAbortRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  const stopStream = useCallback(() => {
    if (streamAbortRef.current) {
      streamAbortRef.current.abort()
      streamAbortRef.current = null
    }

    setStreaming(false)
  }, [])

  const stopInboxPoll = useCallback(() => {
    if (pollAbortRef.current) {
      pollAbortRef.current.abort()
      pollAbortRef.current = null
    }
  }, [])

  const upsertRun = useCallback((incoming: RunView, isIncremental = false) => {
    setRuns(prev => {
      const idx = prev.findIndex(item => item.id === incoming.id)

      if (idx === -1) return [incoming, ...prev]
      const updated = isIncremental ? mergeRun(prev[idx], incoming) : incoming
      const next = [...prev]

      next[idx] = updated

      return next
    })

    setActiveRun(prev => {
      if (!prev || prev.id !== incoming.id) return incoming

      return isIncremental ? mergeRun(prev, incoming) : incoming
    })
  }, [])

  const startStream = useCallback(
    (runId: string, initialCursor: string | null = null) => {
      stopStream()
      const controller = new AbortController()

      streamAbortRef.current = controller
      setStreaming(true)
      setStreamError('')

      const connect = async () => {
        let cursor = initialCursor
        let failures = 0

        while (!controller.signal.aborted && mountedRef.current) {
          try {
            const token = await getToken()
            const params = new URLSearchParams({ run: runId })

            if (cursor) params.set('after', cursor)

            const response = await fetch(`/api/mission-control/hub/stream?${params.toString()}`, {
              cache: 'no-store',
              headers: {
                Accept: 'text/event-stream',
                ...(token ? { Authorization: `Bearer ${token}` } : {})
              },
              signal: controller.signal
            })

            if (!response.ok || !response.body) {
              const payload = (await response.json().catch(() => ({}))) as { error?: string }

              throw new Error(payload.error || 'Could not open the live stream.')
            }

            const reader = response.body.getReader()
            const decoder = new TextDecoder()
            let buffer = ''
            let doneFromServer = false

            failures = 0

            for (;;) {
              const { value, done } = await reader.read()

              if (done) break
              buffer += decoder.decode(value, { stream: true })
              let split = buffer.indexOf('\n\n')

              while (split !== -1) {
                const block = buffer.slice(0, split)

                buffer = buffer.slice(split + 2)
                split = buffer.indexOf('\n\n')

                const eventName = /^event: (.+)$/m.exec(block)?.[1]?.trim()
                const dataLine = /^data: (.+)$/m.exec(block)?.[1]

                if (!dataLine) continue
                let parsed: unknown

                try {
                  parsed = JSON.parse(dataLine)
                } catch {
                  continue
                }

                if (eventName === 'run' && parsed && typeof parsed === 'object') {
                  const nextRun = parsed as RunView
                  const latestEvent = nextRun.events.at(-1)?.id

                  if (latestEvent) cursor = latestEvent
                  if (mountedRef.current && !controller.signal.aborted) upsertRun(nextRun, true)
                } else if (eventName === 'end' && parsed && typeof parsed === 'object') {
                  const info = parsed as { done?: boolean; after?: string | null }

                  if (info.after) cursor = info.after

                  if (info.done) {
                    doneFromServer = true
                    break
                  }
                } else if (eventName === 'error' && parsed && typeof parsed === 'object') {
                  throw new Error((parsed as { error?: string }).error || 'Live stream interrupted.')
                }
              }

              if (doneFromServer) break
            }

            if (doneFromServer) {
              if (mountedRef.current && !controller.signal.aborted) setStreaming(false)

              return
            }
          } catch (cause) {
            if (controller.signal.aborted || !mountedRef.current) return
            failures += 1

            if (failures >= 3) {
              setStreamError(cause instanceof Error ? cause.message : 'Live stream disconnected.')
              setStreaming(false)

              return
            }

            await new Promise<void>(resolve => {
              const timer = window.setTimeout(resolve, Math.min(8_000, 1_500 * failures))

              controller.signal.addEventListener(
                'abort',
                () => {
                  window.clearTimeout(timer)
                  resolve()
                },
                { once: true }
              )
            })
          }
        }
      }

      void connect()
    },
    [stopStream, upsertRun]
  )

  const pollInboxAsk = useCallback(
    (inboxId: string, notBefore: string | null) => {
      stopInboxPoll()
      const controller = new AbortController()

      pollAbortRef.current = controller
      setQueuedInfo({ inboxId, notBefore })
      setStreamError('')

      const startedAt = Date.now()

      const poll = async () => {
        while (!controller.signal.aborted && mountedRef.current) {
          if (Date.now() - startedAt > HUB_POLL_LIMIT_MS) {
            setQueuedInfo(null)
            setStreamError('Your question is still queued in the inbox. Check the Inbox tab or refresh shortly.')

            return
          }

          await new Promise<void>(resolve => {
            const timer = window.setTimeout(resolve, HUB_POLL_MS)

            controller.signal.addEventListener(
              'abort',
              () => {
                window.clearTimeout(timer)
                resolve()
              },
              { once: true }
            )
          })

          if (controller.signal.aborted || !mountedRef.current) return

          try {
            const token = await getToken()

            const response = await fetch(`/api/mission-control/hub?inbox=${encodeURIComponent(inboxId)}`, {
              cache: 'no-store',
              headers: token ? { Authorization: `Bearer ${token}` } : {},
              signal: controller.signal
            })

            const data = (await response.json().catch(() => ({}))) as {
              inbox?: { status?: string; note?: string | null }
              run?: RunView
              error?: string
            }

            if (!response.ok) continue

            if (data.run) {
              setQueuedInfo(null)
              setSelectedRunId(data.run.id)
              upsertRun(data.run, false)
              if (!data.run.done) startStream(data.run.id, data.run.events.at(-1)?.id ?? null)

              return
            }

            if (data.inbox?.status === 'failed' || data.inbox?.status === 'skipped') {
              setQueuedInfo(null)
              setStreamError(data.inbox.note || `Queued ask ${data.inbox.status}.`)

              return
            }
          } catch {
            if (controller.signal.aborted || !mountedRef.current) return
          }
        }
      }

      void poll()
    },
    [startStream, stopInboxPoll, upsertRun]
  )

  const loadHub = useCallback(async () => {
    if (loadAbortRef.current) loadAbortRef.current.abort()
    const controller = new AbortController()

    loadAbortRef.current = controller
    setLoadError('')

    try {
      const token = await getToken()

      const response = await fetch('/api/mission-control/hub', {
        cache: 'no-store',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        signal: controller.signal
      })

      const data = (await response.json().catch(() => ({}))) as Partial<HubSnapshot> & { error?: string }

      if (!response.ok) {
        throw new Error(data.error || 'Ask Hermes is unavailable right now.')
      }

      if (!mountedRef.current || controller.signal.aborted) return

      setEngine(data.engine ?? 'offline')
      setUsage(data.usage ?? null)
      const nextRuns = Array.isArray(data.runs) ? data.runs : []

      setRuns(nextRuns)
      setLoading(false)

      setSelectedRunId(prev => {
        if (prev && nextRuns.some(item => item.id === prev)) return prev

        return nextRuns[0]?.id ?? null
      })

      setActiveRun(prev => {
        if (prev) {
          const fresh = nextRuns.find(item => item.id === prev.id)

          if (fresh) return fresh
        }

        return nextRuns[0] ?? null
      })
    } catch (cause) {
      if (controller.signal.aborted || !mountedRef.current) return
      setLoadError(cause instanceof Error ? cause.message : 'Ask Hermes is unavailable right now.')
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads Hub threads on mount; state updates after fetch resolves
    void loadHub()

    // Consume pending prompt stashed by Home Quick Ask, Pipeline Draft follow-up, Prompts, or Cmd+K.
    try {
      const raw = sessionStorage.getItem('mc-pending-ask')

      if (raw) {
        sessionStorage.removeItem('mc-pending-ask')

        const parsed = (() => {
          try {
            const obj = JSON.parse(raw) as PendingAskPayload | string

            return typeof obj === 'string' ? { prompt: obj } : obj
          } catch {
            return { prompt: raw }
          }
        })()

        if (parsed.prompt) setPrompt(parsed.prompt)
        if (parsed.mode) setMode(normalizeMode(parsed.mode))
        window.setTimeout(() => textareaRef.current?.focus(), 60)
      }
    } catch {
      // sessionStorage may be unavailable.
    }

    const onOpenAsk = (event: Event) => {
      const detail = (event as CustomEvent<PendingAskPayload | undefined>).detail

      if (detail?.prompt !== undefined) setPrompt(detail.prompt)
      if (detail?.mode) setMode(normalizeMode(detail.mode))
      window.setTimeout(() => textareaRef.current?.focus(), 60)
    }

    window.addEventListener('mc-open-ask-hermes', onOpenAsk)

    return () => {
      mountedRef.current = false
      window.removeEventListener('mc-open-ask-hermes', onOpenAsk)
      stopStream()
      stopInboxPoll()
      loadAbortRef.current?.abort()
    }
  }, [loadHub, stopInboxPoll, stopStream])

  const submitPrompt = useCallback(async () => {
    const trimmed = prompt.trim()

    if (!trimmed || submitting) return
    setSubmitting(true)
    setStreamError('')

    try {
      const token = await getToken()

      const response = await fetch('/api/mission-control/hub', {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          action: 'ask',
          prompt: trimmed,
          mode: toApiMode(mode)
        })
      })

      const data = (await response.json().catch(() => ({}))) as {
        run?: RunView
        queued?: { inboxId: string; notBefore: string | null }
        error?: string
      }

      if (!response.ok) {
        const message = data.error || 'Hermes could not start that run.'

        setStreamError(message)
        emitMcToast(message, 'bad')

        return
      }

      setPrompt('')

      if (data.queued?.inboxId) {
        emitMcToast('Queued for Hermes via the event inbox.', 'info')
        pollInboxAsk(data.queued.inboxId, data.queued.notBefore ?? null)

        return
      }

      if (data.run) {
        setQueuedInfo(null)
        setSelectedRunId(data.run.id)
        upsertRun(data.run, false)
        emitMcToast(mode === 'custom_mission' ? 'Mission plan started.' : 'Asked Hermes.', 'ok')

        if (!data.run.done) {
          startStream(data.run.id, data.run.events.at(-1)?.id ?? null)
        }
      }
    } catch {
      setStreamError('Could not reach Ask Hermes. Check your connection and try again.')
      emitMcToast('Could not reach Ask Hermes.', 'bad')
    } finally {
      if (mountedRef.current) setSubmitting(false)
    }
  }, [mode, pollInboxAsk, prompt, startStream, submitting, upsertRun])

  const handleStop = useCallback(async () => {
    if (!activeRun || activeRun.done || stopping) return
    setStopping(true)
    setStreamError('')
    stopStream()

    try {
      const token = await getToken()

      const response = await fetch('/api/mission-control/hub', {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ action: 'stop', runId: activeRun.id })
      })

      const data = (await response.json().catch(() => ({}))) as { run?: RunView; error?: string }

      if (!response.ok) {
        const msg = data.error || 'Could not stop that run.'

        setStreamError(msg)
        emitMcToast(msg, 'bad')

        return
      }

      if (data.run) upsertRun(data.run, false)
      emitMcToast('Run stopped.', 'info')
    } catch {
      setStreamError('Could not reach Ask Hermes to stop this run.')
    } finally {
      if (mountedRef.current) setStopping(false)
    }
  }, [activeRun, stopStream, stopping, upsertRun])

  const handleSelectRun = useCallback(
    (run: RunView) => {
      setSelectedRunId(run.id)
      setActiveRun(run)
      setQueuedInfo(null)
      setStreamError('')
      stopInboxPoll()

      if (!run.done) {
        startStream(run.id, run.events.at(-1)?.id ?? null)
      } else {
        stopStream()
      }
    },
    [startStream, stopInboxPoll, stopStream]
  )

  const handleFormSubmit = (event: FormEvent) => {
    event.preventDefault()
    void submitPrompt()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault()
      void submitPrompt()
    }
  }

  const filteredRuns = useMemo(() => {
    const query = search.trim().toLowerCase()

    if (!query) return runs

    return runs.filter(
      run =>
        run.title.toLowerCase().includes(query) ||
        run.prompt.toLowerCase().includes(query) ||
        run.status.toLowerCase().includes(query)
    )
  }, [runs, search])

  const displayedRun = activeRun && (!selectedRunId || activeRun.id === selectedRunId)
    ? activeRun
    : runs.find(item => item.id === selectedRunId) ?? null

  const tokenBudgetText = usage
    ? usage.dailyTokenBudget
      ? `${usage.tokens.toLocaleString()} / ${usage.dailyTokenBudget.toLocaleString()} tokens`
      : `${usage.tokens.toLocaleString()} tokens today`
    : null

  return (
    <div className='mc-ask-layout'>
      <div className='mc-v2-card mc-setup-pane'>
        <div className='mc-v2-card-head'>
          <h2>Recent threads</h2>
          <button type='button' className='mc-v2-btn is-sm' onClick={() => void loadHub()} disabled={loading}>
            <RefreshCw size={13} aria-hidden='true' /> Refresh
          </button>
        </div>

        <div className='mc-setup-chips'>
          <span className='mc-v2-pill' data-tone={engineTone(engine)}>
            {engineLabel(engine)}
          </span>
          {tokenBudgetText && <span className='mc-v2-pill'>{tokenBudgetText}</span>}
        </div>

        <McSearchField
          value={search}
          onChange={setSearch}
          placeholder='Filter threads…'
          ariaLabel='Filter Ask Hermes threads'
        />

        {loading ? (
          <p className='mc-v2-note'>Loading recent Hermes threads…</p>
        ) : loadError ? (
          <p className='mc-setup-alert' role='alert'>
            {loadError}
          </p>
        ) : filteredRuns.length === 0 ? (
          <div className='mc-v2-empty'>
            <Bot size={18} aria-hidden='true' />
            <strong>{runs.length === 0 ? 'No threads yet' : 'No matching threads'}</strong>
            <p>Ask a quick question or launch a mission plan on the right.</p>
          </div>
        ) : (
          <div className='mc-setup-list'>
            {filteredRuns.map(run => {
              const active = displayedRun?.id === run.id

              return (
                <button
                  key={run.id}
                  type='button'
                  className={`mc-setup-row${active ? ' is-active' : ''}`}
                  onClick={() => handleSelectRun(run)}
                >
                  <div className='mc-setup-row-top'>
                    <span className='mc-setup-row-title'>{run.title}</span>
                    <span className='mc-v2-pill' data-tone={statusTone(run.status)}>
                      {run.status.replaceAll('_', ' ')}
                    </span>
                  </div>
                  <div className='mc-setup-row-meta'>
                    <span>{formatRunMode(run)}</span>
                    <time dateTime={run.createdAt}>{formatStamp(run.createdAt)}</time>
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </div>

      <div className='mc-ask-main'>
        <form className='mc-v2-card mc-ask-composer' onSubmit={handleFormSubmit}>
          <div className='mc-v2-card-head'>
            <div className='mc-ask-head-copy'>
              <h2>Ask Hermes</h2>
              <p className='mc-v2-note'>
                Quick Answer replies in one step; Plan Mission creates a multi-step mission you can track in Workflows.
              </p>
            </div>
            <div className='mc-ask-mode-group' role='group' aria-label='Response mode'>
              <button
                type='button'
                className={`mc-setup-chip${mode === 'direct_answer' ? ' is-active' : ''}`}
                aria-pressed={mode === 'direct_answer'}
                onClick={() => setMode('direct_answer')}
              >
                <Sparkles size={13} aria-hidden='true' /> Quick Answer
              </button>
              <button
                type='button'
                className={`mc-setup-chip${mode === 'custom_mission' ? ' is-active' : ''}`}
                aria-pressed={mode === 'custom_mission'}
                onClick={() => setMode('custom_mission')}
              >
                <Compass size={13} aria-hidden='true' /> Plan Mission
              </button>
            </div>
          </div>

          <textarea
            ref={textareaRef}
            className='mc-setup-textarea mc-ask-textarea'
            rows={4}
            maxLength={3000}
            value={prompt}
            onChange={event => setPrompt(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              mode === 'custom_mission'
                ? 'Describe the outcome you want Hermes to plan and delegate…'
                : 'Ask a question, draft a reply, or summarize context…'
            }
          />

          <div className='mc-ask-composer-foot'>
            <span className='mc-v2-note'>
              {prompt.length}/3000 · ⌘Enter to send
            </span>
            <div className='mc-setup-toolbar'>
              {streaming && activeRun && !activeRun.done && (
                <button
                  type='button'
                  className='mc-v2-btn is-danger is-sm'
                  disabled={stopping}
                  onClick={() => void handleStop()}
                >
                  <Square size={12} aria-hidden='true' /> {stopping ? 'Stopping…' : 'Stop'}
                </button>
              )}
              <button
                type='submit'
                className='mc-v2-btn is-primary is-sm'
                disabled={submitting || !prompt.trim()}
              >
                {submitting ? <Loader2 size={14} className='mc-ask-spin' aria-hidden='true' /> : <Send size={14} aria-hidden='true' />}
                {submitting ? 'Sending…' : mode === 'custom_mission' ? 'Plan mission' : 'Ask Hermes'}
              </button>
            </div>
          </div>
        </form>

        {streamError && (
          <div className='mc-setup-alert mc-ask-alert' role='alert'>
            <AlertCircle size={15} aria-hidden='true' />
            <span>{streamError}</span>
          </div>
        )}

        {queuedInfo && (
          <div className='mc-setup-notice mc-ask-queued' role='status'>
            <Loader2 size={14} className='mc-ask-spin' aria-hidden='true' />
            <span>
              Question queued in the event inbox. Waiting for the worker to start the run
              {queuedInfo.notBefore ? ` (after ${formatStamp(queuedInfo.notBefore)})` : ''}…
            </span>
          </div>
        )}

        <div className='mc-v2-card mc-ask-thread'>
          {!displayedRun ? (
            <div className='mc-v2-empty'>
              <Sparkles size={18} aria-hidden='true' />
              <strong>Ready when you are</strong>
              <p>Select a thread from the left or send a prompt above to stream live output from Hermes.</p>
            </div>
          ) : (
            <>
              <div className='mc-v2-card-head'>
                <div className='mc-ask-head-copy'>
                  <div className='mc-setup-chips'>
                    <span className='mc-v2-pill' data-tone={statusTone(displayedRun.status)}>
                      {displayedRun.status.replaceAll('_', ' ')}
                    </span>
                    <span className='mc-v2-pill'>{formatRunMode(displayedRun)}</span>
                    {streaming && (
                      <span className='mc-v2-pill' data-tone='wait'>
                        <Loader2 size={11} className='mc-ask-spin' aria-hidden='true' /> Live stream
                      </span>
                    )}
                  </div>
                  <h3>{displayedRun.title}</h3>
                </div>
                <div className='mc-setup-toolbar'>
                  {!displayedRun.done && (
                    <button
                      type='button'
                      className='mc-v2-btn is-danger is-sm'
                      disabled={stopping}
                      onClick={() => void handleStop()}
                    >
                      <Square size={12} aria-hidden='true' /> {stopping ? 'Stopping…' : 'Stop'}
                    </button>
                  )}
                  <button
                    type='button'
                    className='mc-v2-btn is-sm'
                    onClick={() => onOpenWorkflow(displayedRun.id)}
                  >
                    Open in Workflows <ArrowRight size={13} aria-hidden='true' />
                  </button>
                </div>
              </div>

              <div className='mc-ask-bubble is-owner'>
                <span className='mc-ask-bubble-role'>You</span>
                <p>{displayedRun.prompt}</p>
              </div>

              {displayedRun.steps.length === 0 ? (
                <div className='mc-ask-bubble is-hermes'>
                  <span className='mc-ask-bubble-role'>Hermes</span>
                  <p className='mc-v2-note'>Preparing steps…</p>
                </div>
              ) : (
                displayedRun.steps.map(step => (
                  <div key={step.id} className='mc-ask-bubble is-hermes'>
                    <div className='mc-ask-step-head'>
                      <span className='mc-ask-bubble-role'>
                        {step.assignee} · {step.title}
                      </span>
                      <span className='mc-v2-pill' data-tone={statusTone(step.status)}>
                        {step.status.replaceAll('_', ' ')}
                      </span>
                    </div>
                    {step.output ? (
                      <MarkdownView content={step.output} />
                    ) : (
                      <p className='mc-v2-note'>
                        {displayedRun.done ? 'No output recorded for this step.' : 'Working on this step…'}
                      </p>
                    )}
                  </div>
                ))
              )}

              {displayedRun.events.length > 0 && (
                <details className='mc-ask-events'>
                  <summary>Activity log ({displayedRun.events.length})</summary>
                  <ul>
                    {displayedRun.events.map(ev => (
                      <li key={ev.id}>
                        <span className='mc-setup-mono'>{formatStamp(ev.at)}</span>
                        <strong>{ev.actor}</strong>
                        <span>{ev.action.replaceAll('_', ' ')}</span>
                        {ev.note && <span className='mc-v2-note'>{ev.note}</span>}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
