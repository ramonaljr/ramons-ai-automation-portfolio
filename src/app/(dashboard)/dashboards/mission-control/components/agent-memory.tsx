'use client'

import { useState } from 'react'

import { Brain, Pencil, Plus, X } from 'lucide-react'

import {
  memoriesForRail,
  memoryKinds,
  memoryMaxChars,
  proposedForAssignment,
  type Memory,
  type MemoryKind
} from '@/lib/mission-control/memories'
import type { MissionEngagement } from '@/lib/mission-control/missions'

import { addMemory, archiveMemory, updateMemory, useMemories } from './use-memories'

function MemoryItem({
  memory,
  note,
  discardLabel,
  onChanged
}: {
  memory: Memory
  note: string
  discardLabel: string
  onChanged: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(memory.content)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(action: () => Promise<{ ok: boolean; error?: string }>) {
    setBusy(true)
    setError('')
    const result = await action()

    setBusy(false)

    if (!result.ok) {
      setError(result.error ?? 'The memory could not be saved.')

      return
    }

    setEditing(false)
    onChanged()
  }

  return (
    <div className='mc-memory-item' data-status={memory.status}>
      <div className='mc-memory-head'>
        <span className='mc-pill mc-pill-subtle'>{memory.kind}</span>
        <span className='mc-memory-note'>{note}</span>
      </div>
      {editing ? (
        <>
          <textarea
            className='mc-memory-input'
            value={draft}
            maxLength={memoryMaxChars}
            rows={3}
            aria-label='Memory text'
            onChange={e => setDraft(e.target.value)}
          />
          <div className='mc-memory-actions'>
            <button
              type='button'
              className='mc-btn-secondary'
              disabled={busy}
              onClick={() => void run(() => updateMemory(memory.id, draft))}
            >
              {busy ? 'Saving…' : 'Save'}
            </button>
            <button
              type='button'
              className='mc-btn-ghost'
              disabled={busy}
              onClick={() => {
                setEditing(false)
                setDraft(memory.content)
              }}
            >
              Cancel
            </button>
          </div>
        </>
      ) : (
        <>
          <p className='mc-memory-text'>{memory.content}</p>
          <div className='mc-memory-actions'>
            <button type='button' className='mc-btn-ghost' disabled={busy} onClick={() => setEditing(true)}>
              <Pencil size={12} aria-hidden='true' /> Edit
            </button>
            <button
              type='button'
              className='mc-btn-ghost'
              disabled={busy}
              onClick={() => void run(() => archiveMemory(memory.id))}
            >
              <X size={12} aria-hidden='true' /> {discardLabel}
            </button>
          </div>
        </>
      )}
      {error && (
        <p className='mc-note' role='alert'>
          {error}
        </p>
      )}
    </div>
  )
}

// The Agent Memory rail: what the agents remember about each client, read from mc_memories. The
// owner can archive, edit or add. Proposed memories wait on their assignment until it is accepted.
export function AgentMemoryRail({ engagements, refreshKey }: { engagements: MissionEngagement[]; refreshKey: string }) {
  const { memories, available, loading, reload } = useMemories(refreshKey)
  const [scope, setScope] = useState('all')
  const [adding, setAdding] = useState(false)
  const [kind, setKind] = useState<MemoryKind>('fact')
  const [target, setTarget] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const visible = memoriesForRail(memories, scope)
  const waiting = memories.filter(memory => memory.status === 'proposed').length

  function engagementName(id: string | null) {
    if (!id) return 'General'
    const engagement = engagements.find(e => e.id === id)

    return engagement ? `${engagement.client} · ${engagement.project}` : 'Unavailable engagement'
  }

  async function add() {
    setBusy(true)
    setError('')
    const result = await addMemory(target || null, kind, text)

    setBusy(false)

    if (!result.ok) {
      setError(result.error ?? 'The memory could not be saved.')

      return
    }

    setText('')
    setAdding(false)
    reload()
  }

  return (
    <section className='mc-memory-rail' aria-label='Agent memories'>
      <div className='mc-memory-rail-head'>
        <span className='aos-eyebrow'>
          <Brain size={13} aria-hidden='true' /> Learned memories
        </span>
        <span className='mc-doc-ver'>{visible.length} active</span>
      </div>

      {!available && <p className='mc-note'>Agent memory is not available until its database update is applied.</p>}
      {available && (
        <>
          <select
            className='mc-memory-input'
            value={scope}
            aria-label='Memory scope'
            onChange={e => setScope(e.target.value)}
          >
            <option value='all'>All memories</option>
            <option value='general'>General only</option>
            {engagements.map(e => (
              <option key={e.id} value={e.id}>
                {e.client} · {e.project}
              </option>
            ))}
          </select>

          {waiting > 0 && (
            <p className='mc-note'>
              {waiting} proposed {waiting === 1 ? 'memory is' : 'memories are'} waiting on a step you have not accepted.
            </p>
          )}
          {loading && <p className='mc-note'>Loading memories…</p>}
          {!loading && visible.length === 0 && (
            <p className='mc-note'>
              Nothing remembered here yet. Agents propose memories on their drafts; they are kept when you accept the
              step.
            </p>
          )}
          {visible.map(memory => (
            <MemoryItem
              key={memory.id}
              memory={memory}
              note={`${engagementName(memory.engagementId)} · ${memory.profile}${memory.acceptedBy === 'auto' ? ' · auto' : ''}`}
              discardLabel='Archive'
              onChanged={reload}
            />
          ))}

          {adding ? (
            <div className='mc-memory-item'>
              <div className='mc-memory-actions'>
                <select
                  className='mc-memory-input'
                  value={kind}
                  aria-label='Memory kind'
                  onChange={e => setKind(e.target.value as MemoryKind)}
                >
                  {memoryKinds.map(k => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
                <select
                  className='mc-memory-input'
                  value={target}
                  aria-label='Memory engagement'
                  onChange={e => setTarget(e.target.value)}
                >
                  <option value=''>General (every mission)</option>
                  {engagements.map(e => (
                    <option key={e.id} value={e.id}>
                      {e.client} · {e.project}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                className='mc-memory-input'
                value={text}
                maxLength={memoryMaxChars}
                rows={3}
                placeholder='One durable sentence, 10 to 500 characters. No secrets or personal data.'
                aria-label='New memory text'
                onChange={e => setText(e.target.value)}
              />
              <div className='mc-memory-actions'>
                <button
                  type='button'
                  className='mc-btn-secondary'
                  disabled={busy || text.trim().length < 10}
                  onClick={() => void add()}
                >
                  {busy ? 'Saving…' : 'Save memory'}
                </button>
                <button type='button' className='mc-btn-ghost' disabled={busy} onClick={() => setAdding(false)}>
                  Cancel
                </button>
              </div>
              {error && (
                <p className='mc-note' role='alert'>
                  {error}
                </p>
              )}
            </div>
          ) : (
            <button type='button' className='mc-btn-ghost' onClick={() => setAdding(true)}>
              <Plus size={13} aria-hidden='true' /> Add a memory
            </button>
          )}
        </>
      )}
    </section>
  )
}

// Memories an agent proposed on this assignment. They are kept only if the step is accepted and
// dropped if it is returned, so the owner can edit or discard them before deciding.
export function ProposedMemories({
  assignmentId,
  memories,
  onChanged
}: {
  assignmentId: string
  memories: Memory[]
  onChanged: () => void
}) {
  const proposed = proposedForAssignment(memories, assignmentId)

  if (!proposed.length) return null

  return (
    <section className='mc-memory-proposed' aria-label='Proposed agent memories'>
      <strong className='mc-consult-title'>
        <Brain size={14} aria-hidden='true' /> Proposed memories ({proposed.length})
      </strong>
      <p className='mc-note'>Kept for later steps only if you accept this step. Returning it discards them.</p>
      {proposed.map(memory => (
        <MemoryItem
          key={memory.id}
          memory={memory}
          note={`proposed by ${memory.profile}`}
          discardLabel='Discard'
          onChanged={onChanged}
        />
      ))}
    </section>
  )
}
