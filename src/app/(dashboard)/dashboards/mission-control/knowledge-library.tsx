'use client'

import { useCallback, useEffect, useState } from 'react'

import { getSupabase } from '@/lib/supabase'
import type { LibraryItem, LibrarySnapshot, LibraryVersion } from '@/lib/mission-control/library'

export function KnowledgeLibrary() {
  const [snapshot, setSnapshot] = useState<LibrarySnapshot | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState('all')
  const [selected, setSelected] = useState<LibraryItem | null>(null)
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<'sop' | 'artifact'>('sop')
  const [content, setContent] = useState('')
  const [engagementId, setEngagementId] = useState('')

  const request = useCallback(async (command?: object) => {
    const session = await getSupabase()?.auth.getSession()
    const token = session?.data.session?.access_token

    const response = await fetch('/api/mission-control/library', {
      method: command ? 'POST' : 'GET',
      cache: 'no-store',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(command ? { 'Content-Type': 'application/json' } : {})
      },
      ...(command ? { body: JSON.stringify(command) } : {})
    })

    const data = await response.json()

    if (!response.ok) throw new Error(data.error || 'Library unavailable.')
    setSnapshot(data)
    setError('')

    return data as LibrarySnapshot
  }, [])

  useEffect(() => {
    void request().catch(e => setError(e.message))
  }, [request])

  function edit(item: LibraryItem | null, version?: LibraryVersion) {
    setSelected(item)
    const value = version || item?.versions.find(v => v.version === item.currentVersion)

    setTitle(value?.title || '')
    setKind(value?.kind || 'sop')
    setContent(value?.content || '')
    setEngagementId(item?.engagementId || '')
  }

  async function save(command: object) {
    setBusy(true)

    try {
      const data = await request(command)

      if (selected) {
        const updated = data.items.find(item => item.id === selected.id)

        if (updated) edit(updated)
      } else edit(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.')
    } finally {
      setBusy(false)
    }
  }

  const items =
    snapshot?.items.filter(item => {
      const current = item.versions.find(v => v.version === item.currentVersion)

      return (
        (scope === 'all' || (scope === 'global' ? !item.engagementId : item.engagementId === scope)) &&
        (!query.trim() || `${current?.title} ${current?.content}`.toLowerCase().includes(query.toLowerCase().trim()))
      )
    }) || []

  return (
    <section className='mc-panel mc-live-section' aria-labelledby='mc-library-title'>
      <div className='mc-panel-heading'>
        <div>
          <span>OWNER-APPROVED KNOWLEDGE</span>
          <h3 id='mc-library-title'>SOP &amp; artifact library</h3>
        </div>
      </div>
      <p className='mc-note'>
        Save approved reference material for all engagements or a single client project. Each save creates a new
        version; restoring copies an earlier version into a new revision.
      </p>
      {error && (
        <p className='mc-live-alert' role='alert'>
          {error}{' '}
          <button type='button' onClick={() => void request().catch(e => setError(e.message))}>
            Refresh
          </button>
        </p>
      )}
      {!snapshot && !error && <p className='mc-note'>Loading library…</p>}
      {snapshot && (
        <>
          <div className='mc-live-form'>
            <label>
              Search
              <input value={query} onChange={e => setQuery(e.target.value)} />
            </label>
            <label>
              Scope
              <select value={scope} onChange={e => setScope(e.target.value)}>
                <option value='all'>All scopes</option>
                <option value='global'>All engagements</option>
                {snapshot.engagements.map(e => (
                  <option key={e.id} value={e.id}>
                    {e.client} · {e.project}
                  </option>
                ))}
              </select>
            </label>
            <button type='button' onClick={() => edit(null)}>
              New item
            </button>
          </div>
          {items.length ? (
            items.map(item => {
              const current = item.versions.find(v => v.version === item.currentVersion)
              const engagement = snapshot.engagements.find(e => e.id === item.engagementId)

              return (
                <button
                  type='button'
                  className='mc-live-choice'
                  key={item.id}
                  onClick={() => edit(item)}
                  aria-pressed={selected?.id === item.id}
                >
                  <strong>{current?.title}</strong>
                  <span>
                    {current?.kind.toUpperCase()} · v{item.currentVersion} ·{' '}
                    {item.engagementId
                      ? engagement
                        ? `${engagement.client} · ${engagement.project}`
                        : 'Unavailable engagement'
                      : 'All engagements'}
                  </span>
                </button>
              )
            })
          ) : (
            <p className='mc-note'>No items match this scope and search.</p>
          )}
          <form
            className='mc-live-form'
            onSubmit={e => {
              e.preventDefault()
              void save(
                selected
                  ? { action: 'save', id: selected.id, expectedVersion: selected.currentVersion, title, kind, content }
                  : { action: 'create', engagementId: engagementId || null, title, kind, content }
              )
            }}
          >
            <label>
              Title
              <input required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} />
            </label>
            <label>
              Type
              <select value={kind} onChange={e => setKind(e.target.value as 'sop' | 'artifact')}>
                <option value='sop'>SOP</option>
                <option value='artifact'>Artifact</option>
              </select>
            </label>
            <label>
              Scope
              <select value={engagementId} disabled={!!selected} onChange={e => setEngagementId(e.target.value)}>
                <option value=''>All engagements</option>
                {snapshot.engagements.map(e => (
                  <option key={e.id} value={e.id}>
                    {e.client} · {e.project}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Approved content
              <textarea
                required
                maxLength={12000}
                rows={6}
                value={content}
                onChange={e => setContent(e.target.value)}
              />
            </label>
            <button type='submit' disabled={busy}>
              {selected ? 'Save new version' : 'Create approved item'}
            </button>
          </form>
          {selected && (
            <div>
              <h4>Version history</h4>
              {selected.versions.map(v => (
                <div className='mc-live-row' key={v.version}>
                  <span>
                    v{v.version} · {v.title} · {new Date(v.createdAt).toLocaleString()}
                    {v.version === selected.currentVersion ? ' · Current' : ''}
                  </span>
                  <span>
                    <button type='button' onClick={() => edit(selected, v)}>
                      View in editor
                    </button>
                    {v.version !== selected.currentVersion && (
                      <button
                        type='button'
                        disabled={busy}
                        onClick={() =>
                          void save({
                            action: 'restore',
                            id: selected.id,
                            expectedVersion: selected.currentVersion,
                            version: v.version
                          })
                        }
                      >
                        {' '}
                        Restore
                      </button>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  )
}
