'use client'

import { useState } from 'react'

import { checkTargets, fmtKpi, rangeOf } from '@/lib/ideas/pure'
import type { IdeaMessage, IdeaRunRow, TargetEntry } from '@/lib/ideas/types'

interface GateOption {
  id: string
  label: string
  detail?: string
}

function gateItemsForRun(row: IdeaRunRow): GateOption[] {
  const data = row.data ?? {}

  if (row.status === 'waiting_gate1') {
    if (Array.isArray(data.pains) && data.pains.length) {
      return data.pains.map((p) => ({
        id: String(p.id),
        label: p.pain,
        detail: p.severity != null ? `Severity ${p.severity}/10` : undefined
      }))
    }

    if (Array.isArray(data.problems) && data.problems.length) {
      return data.problems.map((p) => ({
        id: String(p.id),
        label: String(p.problem ?? p.id),
        detail: p.severity != null ? `Severity ${p.severity}/10` : undefined
      }))
    }
  }

  if (row.status === 'waiting_gate2') {
    if (Array.isArray(data.ideas) && data.ideas.length) {
      const rankMap = new Map((data.ranking ?? []).map((r) => [String(r.id), r]))

      return data.ideas.map((idea) => {
        const rank = rankMap.get(String(idea.id))
        const rec = rank?.recommendation ? ` · ${rank.recommendation.toUpperCase()}` : ''
        const score = rank?.total != null ? `Score ${rank.total}` : ''

        return {
          id: String(idea.id),
          label: idea.title,
          detail: `${score}${rec}`.trim() || undefined
        }
      })
    }

    if (Array.isArray(data.automations) && data.automations.length) {
      return data.automations.map((a) => ({
        id: String(a.id),
        label: a.name ?? a.spec?.name ?? String(a.id)
      }))
    }
  }

  return []
}

export function RunChat({
  run,
  messages,
  busy,
  onSendMessage,
  onAnswerQuestion,
  onAnswerGate
}: {
  run: IdeaRunRow
  messages: IdeaMessage[]
  busy: boolean
  onSendMessage: (body: string, kind: 'text' | 'note') => Promise<void>
  onAnswerQuestion: (messageId: string, answer: string) => Promise<void>
  onAnswerGate: (answer: unknown) => Promise<void>
}) {
  const [text, setText] = useState('')
  const [kind, setKind] = useState<'text' | 'note'>('note')
  const [qReply, setQReply] = useState<Record<string, string>>({})
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [targetDraft, setTargetDraft] = useState<Record<number, { low?: string; high?: string }>>({})
  const [gateError, setGateError] = useState('')

  const targets: TargetEntry[] = Array.isArray(run.data?.map?.proposed_targets)
    ? run.data.map!.proposed_targets!
    : Array.isArray(run.data?.map?.targets)
      ? run.data.map!.targets!
      : []

  const isTargetsGate =
    run.status === 'waiting_gate1' &&
    (run.gate?.kind === 'targets' || (targets.length > 0 && !run.data?.pains?.length && !run.data?.problems?.length))

  const gateOptions = isTargetsGate ? [] : gateItemsForRun(run)
  const pendingQuestion = messages.find((m) => m.kind === 'question' && !m.answered_at)

  async function submitNote(e: React.FormEvent) {
    e.preventDefault()
    if (!text.trim()) return
    await onSendMessage(text.trim(), kind)
    setText('')
  }

  async function submitGate() {
    setGateError('')

    if (isTargetsGate) {
      const check = checkTargets(targets, targetDraft)

      if (!check.ok) {
        setGateError(check.errs.find(Boolean) ?? 'Check target values.')

        return
      }

      await onAnswerGate({ targets: check.targets })

      return
    }

    if (!selectedIds.length) {
      setGateError('Select at least one item to continue.')

      return
    }

    await onAnswerGate({ ids: selectedIds })
  }

  return (
    <section className='ideas-card' aria-label='Run conversation and gates'>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <h3 className='ideas-serif' style={{ margin: 0, fontSize: 18 }}>
          Run Log & Decisions
        </h3>
        <span className='ideas-pill'>{messages.length} messages</span>
      </div>

      <details className='ideas-thread-trace' style={{ marginBottom: 14 }}>
        <summary style={{ cursor: 'pointer', fontSize: 12, fontWeight: 600, color: 'var(--ideas-ink-2)' }}>
          Agent Execution Thread · Stage: {run.stage || 'queued'} · Status: {run.status}
        </summary>
        <div className='ideas-thread-rail'>
          <div className='ideas-thread-step'>
            <span>✓</span>
            <span>Intake &amp; Context Loaded ({run.run})</span>
          </div>
          <div className='ideas-thread-step'>
            <span>{run.status === 'done' ? '✓' : '•'}</span>
            <span>Current Stage: {run.stage || 'initializing'}</span>
          </div>
          <div className='ideas-thread-step'>
            <span>{messages.length > 0 ? '✓' : '•'}</span>
            <span>{messages.length} worker/owner trace events recorded</span>
          </div>
        </div>
      </details>

      {pendingQuestion ? (
        <div
          style={{
            padding: 14,
            borderRadius: 12,
            border: '1px solid var(--ideas-accent)',
            background: 'var(--ideas-surface-2)',
            marginBottom: 14
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ideas-accent)', marginBottom: 6 }}>
            Question from worker
          </div>
          <p style={{ margin: '0 0 10px', fontSize: 14 }}>{pendingQuestion.body}</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              className='ideas-input'
              style={{ flex: '1 1 220px' }}
              value={qReply[pendingQuestion.id] ?? ''}
              onChange={(e) => setQReply((prev) => ({ ...prev, [pendingQuestion.id]: e.target.value }))}
              placeholder='Type your answer...'
              aria-label='Answer worker question'
            />
            <button
              type='button'
              className='ideas-btn ideas-btn-primary'
              disabled={busy || !(qReply[pendingQuestion.id] ?? '').trim()}
              onClick={() => void onAnswerQuestion(pendingQuestion.id, qReply[pendingQuestion.id] ?? '')}
            >
              Send Answer
            </button>
          </div>
        </div>
      ) : null}

      {(run.status === 'waiting_gate1' || run.status === 'waiting_gate2') ? (
        <div
          style={{
            padding: 14,
            borderRadius: 12,
            border: '1px solid var(--ideas-accent)',
            background: 'var(--ideas-surface-2)',
            marginBottom: 14
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ideas-accent)', marginBottom: 8 }}>
            {run.status === 'waiting_gate1' ? 'Gate 1 — Review & Confirm' : 'Gate 2 — Select Finalists'}
          </div>

          {isTargetsGate ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {targets.map((t, idx) => {
                const draft = targetDraft[idx] ?? {}

                return (
                  <div key={`${t.kpi}-${idx}`} className='ideas-card' style={{ padding: 12 }}>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>{t.kpi}</div>
                    <div style={{ fontSize: 12, color: 'var(--ideas-ink-3)', marginBottom: 8 }}>
                      Baseline: {fmtKpi(rangeOf(t.baseline), t.unit)} ({t.direction === 'decrease' ? 'decrease' : 'increase'})
                    </div>
                    <div className='ideas-grid-2'>
                      <label className='ideas-field'>
                        <span className='ideas-label'>Target Low ({t.unit})</span>
                        <input
                          type='number'
                          step='any'
                          className='ideas-input'
                          value={draft.low ?? String(t.target?.low ?? '')}
                          onChange={(e) =>
                            setTargetDraft((prev) => ({
                              ...prev,
                              [idx]: { ...prev[idx], low: e.target.value }
                            }))
                          }
                        />
                      </label>
                      <label className='ideas-field'>
                        <span className='ideas-label'>Target High ({t.unit})</span>
                        <input
                          type='number'
                          step='any'
                          className='ideas-input'
                          value={draft.high ?? String(t.target?.high ?? '')}
                          onChange={(e) =>
                            setTargetDraft((prev) => ({
                              ...prev,
                              [idx]: { ...prev[idx], high: e.target.value }
                            }))
                          }
                        />
                      </label>
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {gateOptions.map((opt) => {
                const checked = selectedIds.includes(opt.id)

                return (
                  <label key={opt.id} className='ideas-checkbox-row'>
                    <input
                      type='checkbox'
                      checked={checked}
                      onChange={(e) =>
                        setSelectedIds((prev) =>
                          e.target.checked ? [...prev, opt.id] : prev.filter((x) => x !== opt.id)
                        )
                      }
                    />
                    <span>
                      <strong style={{ display: 'block', fontSize: 14 }}>{opt.label}</strong>
                      {opt.detail ? (
                        <span style={{ fontSize: 12, color: 'var(--ideas-ink-3)' }}>{opt.detail}</span>
                      ) : null}
                    </span>
                  </label>
                )
              })}
            </div>
          )}

          {gateError ? (
            <p style={{ color: 'var(--ideas-err)', fontSize: 13, margin: '8px 0 0' }}>{gateError}</p>
          ) : null}

          <div style={{ marginTop: 12 }}>
            <button type='button' className='ideas-btn ideas-btn-primary' disabled={busy} onClick={() => void submitGate()}>
              Approve & Continue
            </button>
          </div>
        </div>
      ) : null}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 280, overflowY: 'auto', marginBottom: 12 }}>
        {messages.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--ideas-ink-3)' }}>No messages yet.</p>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              style={{
                padding: '9px 12px',
                borderRadius: 10,
                background: m.role === 'user' ? 'var(--ideas-surface-2)' : 'var(--ideas-bg)',
                border: '1px solid var(--ideas-border)',
                fontSize: 13
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 11, color: 'var(--ideas-ink-3)', marginBottom: 4 }}>
                <span>
                  {m.role.toUpperCase()} · {m.kind}
                </span>
                <span>{new Date(m.at).toLocaleTimeString()}</span>
              </div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{m.body}</div>
              {m.answer ? (
                <div style={{ marginTop: 6, fontSize: 12, color: 'var(--ideas-ok)' }}>
                  Answered: {typeof m.answer.text === 'string' ? m.answer.text : JSON.stringify(m.answer)}
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>

      <form onSubmit={(e) => void submitNote(e)} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <select
          className='ideas-select'
          style={{ width: 120 }}
          value={kind}
          onChange={(e) => setKind(e.target.value as 'text' | 'note')}
          aria-label='Message kind'
        >
          <option value='note'>Stage Note</option>
          <option value='text'>Chat</option>
        </select>
        <input
          className='ideas-input'
          style={{ flex: '1 1 200px' }}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder='Add steering context for the next stage...'
          aria-label='Message text'
        />
        <button type='submit' className='ideas-btn' disabled={busy || !text.trim()}>
          Send
        </button>
      </form>
    </section>
  )
}
