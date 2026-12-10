'use client'

import { useCallback, useEffect, useState } from 'react'

import { missionAssignees } from '@/lib/mission-control/missions'
import type { LibraryItem, LibrarySnapshot, LibraryVersion } from '@/lib/mission-control/library'
import { formatStamp } from '@/lib/mission-control/time'
import { getSupabase } from '@/lib/supabase'

type LibraryItemWithDepartments = LibraryItem & { departments?: string[] }

function deptLabel(id: string) {
  return missionAssignees.find(a => a.id === id)?.department || id
}

export function KnowledgeLibrary() {
  const [snapshot, setSnapshot] = useState<LibrarySnapshot | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState('all')
  const [deptFilter, setDeptFilter] = useState('all')
  const [selected, setSelected] = useState<LibraryItemWithDepartments | null>(null)
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<'sop' | 'artifact'>('sop')
  const [content, setContent] = useState('')
  const [engagementId, setEngagementId] = useState('')
  const [departments, setDepartments] = useState<string[]>([])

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

  function edit(item: LibraryItemWithDepartments | null, version?: LibraryVersion) {
    setSelected(item)
    const value = version || item?.versions.find(v => v.version === item.currentVersion)

    setTitle(value?.title || '')
    setKind(value?.kind || 'sop')
    setContent(value?.content || '')
    setEngagementId(item?.engagementId || '')
    setDepartments(item?.departments ?? [])
  }

  function toggleDepartment(id: string) {
    setDepartments(prev => (prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]))
  }

  async function save(command: object) {
    setBusy(true)

    try {
      const data = await request(command)

      if (selected) {
        const updated = data.items.find(item => item.id === selected.id) as LibraryItemWithDepartments | undefined

        if (updated) edit(updated)
      } else edit(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.')
    } finally {
      setBusy(false)
    }
  }

  const items =
    (snapshot?.items as LibraryItemWithDepartments[] | undefined)?.filter(item => {
      const current = item.versions.find(v => v.version === item.currentVersion)
      const itemDepts = item.departments ?? []

      const matchesDept =
        deptFilter === 'all' ||
        (deptFilter === 'unscoped' ? itemDepts.length === 0 : itemDepts.includes(deptFilter))

      return (
        matchesDept &&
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
        Save approved reference material for all engagements or a single client project. Tag departments to scope
        continuity memory, or leave untagged for all departments.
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
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder='Filter by title or content…' />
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
            <label>
              Department
              <select value={deptFilter} onChange={e => setDeptFilter(e.target.value)}>
                <option value='all'>All departments</option>
                <option value='unscoped'>Unscoped (all)</option>
                {missionAssignees.map(a => (
                  <option key={a.id} value={a.id}>
                    {a.department}
                  </option>
                ))}
              </select>
            </label>
            <button type='button' className='mc-btn-secondary' onClick={() => edit(null)}>
              New item
            </button>
          </div>
          {items.length ? (
            <div className='mc-library-list'>
              {items.map(item => {
                const current = item.versions.find(v => v.version === item.currentVersion)
                const engagement = snapshot.engagements.find(e => e.id === item.engagementId)
                const itemDepts = item.departments ?? []

                return (
                  <button
                    type='button'
                    className='mc-live-choice mc-library-item'
                    key={item.id}
                    onClick={() => edit(item)}
                    aria-pressed={selected?.id === item.id}
                  >
                    <div>
                      <strong>{current?.title}</strong>
                      <span>
                        {current?.kind.toUpperCase()} · v{item.currentVersion} ·{' '}
                        {item.engagementId
                          ? engagement
                            ? `${engagement.client} · ${engagement.project}`
                            : 'Unavailable engagement'
                          : 'All engagements'}
                      </span>
                    </div>
                    {itemDepts.length > 0 && (
                      <div className='mc-dept-tags'>
                        {itemDepts.map(d => (
                          <span key={d} className='mc-pill mc-pill-subtle'>
                            {deptLabel(d)}
                          </span>
                        ))}
                      </div>
                    )}
                  </button>
                )
              })}
            </div>
          ) : (
            <p className='mc-note'>No items match this scope, department, and search.</p>
          )}
          <form
            className='mc-live-form mc-library-editor'
            onSubmit={e => {
              e.preventDefault()
              void save(
                selected
                  ? {
                      action: 'save',
                      id: selected.id,
                      expectedVersion: selected.currentVersion,
                      title,
                      kind,
                      content,
                      departments
                    }
                  : {
                      action: 'create',
                      engagementId: engagementId || null,
                      title,
                      kind,
                      content,
                      departments
                    }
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
            <div className='mc-form-span-full mc-dept-selector'>
              <span className='mc-field-label'>Departments (optional — leave empty for all)</span>
              <div className='mc-dept-chips' role='group' aria-label='Select departments'>
                {missionAssignees.map(a => {
                  const active = departments.includes(a.id)

                  return (
                    <button
                      key={a.id}
                      type='button'
                      className='mc-filter-pill'
                      aria-pressed={active}
                      onClick={() => toggleDepartment(a.id)}
                    >
                      {a.department}
                    </button>
                  )
                })}
              </div>
            </div>
            <label className='mc-form-span-full'>
              Approved content
              <textarea
                required
                maxLength={12000}
                rows={6}
                value={content}
                onChange={e => setContent(e.target.value)}
              />
            </label>
            <button type='submit' className='mc-btn-primary' disabled={busy}>
              {selected ? 'Save new version' : 'Create approved item'}
            </button>
          </form>
          {selected && (
            <div className='mc-library-history'>
              <h4>Version history</h4>
              {selected.versions.map(v => (
                <div className='mc-live-row' key={v.version}>
                  <span>
                    v{v.version} · {v.title} · {formatStamp(v.createdAt)}
                    {v.version === selected.currentVersion ? ' · Current' : ''}
                  </span>
                  <span className='mc-live-actions'>
                    <button type='button' className='mc-btn-ghost' onClick={() => edit(selected, v)}>
                      View in editor
                    </button>
                    {v.version !== selected.currentVersion && (
                      <button
                        type='button'
                        className='mc-btn-secondary'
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
