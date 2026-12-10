'use client'

import { useMemo, useState, type FormEvent } from 'react'

import { Download, Search } from 'lucide-react'

import { backlinks, brainMarkdown, buildBrain, searchBrain, topicKey } from '@/lib/mission-control/brain'
import { memoryMaxChars, type MemoryKind } from '@/lib/mission-control/memories'
import { formatClock } from '@/lib/mission-control/time'

import { addMemory, useMemories } from './use-memories'

import './brain-section.css'

export function BrainSection({ refreshKey }: { refreshKey: string }) {
  const { memories, available, loading, reload } = useMemories(refreshKey)
  const [query, setQuery] = useState('')
  const [topic, setTopic] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [kind, setKind] = useState<MemoryKind>('fact')
  const [note, setNote] = useState('')

  const brain = useMemo(() => buildBrain(memories), [memories])

  const shown = useMemo(() => {
    const matching = searchBrain(brain.notes, query)

    return topic ? matching.filter(item => item.topics.some(name => topicKey(name) === topic)) : matching
  }, [brain.notes, query, topic])

  const exportNotes = () => {
    const text = brainMarkdown(brain.notes, new Date().toISOString())
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }))
    const link = document.createElement('a')

    link.href = url
    link.download = `mission-control-brain-${new Date().toISOString().slice(0, 10)}.md`
    link.click()
    URL.revokeObjectURL(url)
  }

  const add = async (event: FormEvent) => {
    event.preventDefault()
    const result = await addMemory(null, kind, draft.trim())

    setNote(result.ok ? 'Saved to the Brain.' : (result.error ?? 'The note could not be saved.'))

    if (result.ok) {
      setDraft('')
      reload()
    }
  }

  return (
    <section className='mc-brain' aria-label='Brain'>
      <header className='mc-brain-head'>
        <div>
          <h3>Brain</h3>
          <p>
            Notes Hermes reads before each run and proposes after it. Link notes with [[topic]], for example [[Acme]].
          </p>
        </div>
        <button type='button' onClick={exportNotes} disabled={!brain.notes.length}>
          <Download size={14} aria-hidden='true' /> Export
        </button>
      </header>

      <label className='mc-brain-search'>
        <Search size={14} aria-hidden='true' />
        <input
          type='search'
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder='Search notes'
          aria-label='Search the Brain'
        />
      </label>

      {brain.topics.length > 0 && (
        <div className='mc-brain-topics' role='group' aria-label='Topics'>
          <button type='button' className={topic === null ? 'is-active' : undefined} onClick={() => setTopic(null)}>
            All
          </button>
          {brain.topics.map(item => (
            <button
              key={item.key}
              type='button'
              className={topic === item.key ? 'is-active' : undefined}
              onClick={() => setTopic(item.key)}
            >
              {item.name} · {item.notes.length}
            </button>
          ))}
        </div>
      )}

      {!available ? (
        <p className='mc-brain-empty'>The Brain is unavailable right now.</p>
      ) : loading ? (
        <p className='mc-brain-empty'>Loading notes...</p>
      ) : shown.length === 0 ? (
        <p className='mc-brain-empty'>
          {brain.notes.length ? 'No notes match.' : 'No notes yet. Add the first one below.'}
        </p>
      ) : (
        <ul className='mc-brain-notes'>
          {shown.map(item => {
            const links = openId === item.id ? backlinks(item, brain.notes) : []

            return (
              <li key={item.id}>
                <button type='button' onClick={() => setOpenId(openId === item.id ? null : item.id)}>
                  <strong>{item.title}</strong>
                  <span>
                    {item.kind} · {item.status} · {formatClock(item.createdAt, false)}
                  </span>
                </button>
                {openId === item.id && (
                  <div className='mc-brain-open'>
                    <p>{item.content}</p>
                    {item.topics.length > 0 && <p className='mc-brain-meta'>Topics: {item.topics.join(', ')}</p>}
                    <p className='mc-brain-meta'>
                      {links.length
                        ? `Linked notes: ${links.map(other => other.title).join('; ')}`
                        : 'No other notes share its topics yet.'}
                    </p>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <form className='mc-brain-add' onSubmit={add}>
        <select value={kind} onChange={event => setKind(event.target.value as MemoryKind)} aria-label='Note kind'>
          <option value='fact'>Fact</option>
          <option value='decision'>Decision</option>
          <option value='preference'>Preference</option>
        </select>
        <input
          value={draft}
          onChange={event => setDraft(event.target.value)}
          maxLength={memoryMaxChars}
          placeholder='Add a note, 10 to 500 characters'
          aria-label='New note'
        />
        <button type='submit' disabled={draft.trim().length < 10}>
          Add
        </button>
      </form>
      {note && (
        <p className='mc-brain-meta' role='status'>
          {note}
        </p>
      )}
    </section>
  )
}
