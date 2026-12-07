'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'

import { FileText, History, Pencil, Plus, RotateCcw, Search, Sparkles, Trash2, Users } from 'lucide-react'

import { relativeTimeShort } from '@/lib/mission-control/agentos-metrics'
import type { LibraryItem, LibrarySnapshot, LibraryVersion } from '@/lib/mission-control/library'
import { missionAssignees } from '@/lib/mission-control/missions'
import { getSupabase } from '@/lib/supabase'

import { MarkdownView } from '../components/markdown-view'
import { useMissionControl } from '../mission-control-context'

type LibraryItemWithMeta = LibraryItem & {
  source?: string
  publishedBy?: string
  author?: string
  agentId?: string
  missionId?: string
}

const ASSIGNEE_IDS = new Set<string>(missionAssignees.map(a => a.id))

export function getPublicationBadge(
  item: LibraryItemWithMeta,
  version?: LibraryVersion
): { label: 'Agent-published' | 'Owner SOP'; tone: 'accent' | 'ok' } {
  const hasOwnerMeta =
    item.source === 'owner' || item.publishedBy === 'owner' || item.author === 'owner'

  if (hasOwnerMeta) {
    return { label: 'Owner SOP', tone: 'ok' }
  }

  const hasAgentMeta = Boolean(
    item.source === 'agent' ||
      item.source === 'worker' ||
      item.agentId ||
      item.missionId ||
      (item.publishedBy && ASSIGNEE_IDS.has(item.publishedBy)) ||
      (item.author && ASSIGNEE_IDS.has(item.author))
  )

  if (hasAgentMeta || (item.departments.length > 0 && version?.kind !== 'sop')) {
    return { label: 'Agent-published', tone: 'accent' }
  }

  if (version?.kind === 'sop') {
    return { label: 'Owner SOP', tone: 'ok' }
  }

  return item.departments.length > 0
    ? { label: 'Agent-published', tone: 'accent' }
    : { label: 'Owner SOP', tone: 'ok' }
}

function estimateReadMinutes(chars: number): number {
  return Math.max(1, Math.ceil(chars / 1200))
}

function deptLabel(id: string) {
  return missionAssignees.find(a => a.id === id)?.department || id
}

function getCurrentVersion(item: LibraryItem): LibraryVersion | undefined {
  return item.versions.find(v => v.version === item.currentVersion) ?? item.versions[0]
}

export function ContentView() {
  const { missionsData } = useMissionControl()
  const [snapshot, setSnapshot] = useState<LibrarySnapshot | null>(null)
  const [error, setError] = useState('')
  const [statusNote, setStatusNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)

  const [agentFilter, setAgentFilter] = useState<string>('all')
  const [viewMode, setViewMode] = useState<'library' | 'memory'>('library')
  const [memoryPaused, setMemoryPaused] = useState(false)
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [archivedIds, setArchivedIds] = useState<string[]>([])

  // Editor state
  const [mode, setMode] = useState<'view' | 'edit' | 'create'>('view')
  const [previewInEdit, setPreviewInEdit] = useState(false)
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<'sop' | 'artifact'>('artifact')
  const [content, setContent] = useState('')
  const [engagementId, setEngagementId] = useState('')
  const [departments, setDepartments] = useState<string[]>([])
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [expandedLongForm, setExpandedLongForm] = useState(false)

  const requestLibrary = useCallback(async (command?: object) => {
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

    const data = await response.json().catch(() => ({}))

    if (!response.ok) {
      throw new Error(data.error || 'Library unavailable.')
    }

    setSnapshot(data as LibrarySnapshot)
    setError('')

    return data as LibrarySnapshot
  }, [])

  useEffect(() => {
    let active = true

    void requestLibrary()
      .then(data => {
        if (!active) return

        if (data.items.length > 0) {
          setSelectedId(prev => prev ?? data.items[0].id)
        }
      })
      .catch(e => {
        if (active) setError(e instanceof Error ? e.message : 'Library unavailable.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [requestLibrary])

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('mc-memory-paused')

      if (saved === 'true') window.setTimeout(() => setMemoryPaused(true), 0)
    } catch {
      /* ignore */
    }
  }, [])

  function toggleMemoryPaused() {
    setMemoryPaused(prev => {
      const next = !prev

      try {
        window.localStorage.setItem('mc-memory-paused', String(next))
      } catch {
        /* ignore */
      }

      return next
    })
  }

  const allItems = useMemo(() => {
    const items = snapshot?.items ?? []

    return [...items]
      .filter(item => !archivedIds.includes(item.id))
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
  }, [snapshot, archivedIds])

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase()

    return allItems.filter(item => {
      const current = getCurrentVersion(item)
      const depts = item.departments ?? []
      const matchesAgent = agentFilter === 'all' || depts.includes(agentFilter)

      const matchesQuery =
        !q ||
        `${current?.title ?? ''} ${current?.content ?? ''}`.toLowerCase().includes(q) ||
        depts.some(d => deptLabel(d).toLowerCase().includes(q))

      return matchesAgent && matchesQuery
    })
  }, [allItems, agentFilter, query])

  const selectedItem = useMemo(
    () => allItems.find(item => item.id === selectedId) ?? filteredItems[0] ?? null,
    [allItems, filteredItems, selectedId]
  )

  const selectedVersion = selectedItem ? getCurrentVersion(selectedItem) : undefined

  // KPI computations
  const totalDocs = allItems.length

  const agentsWritingCount = useMemo(() => {
    const uniqueDepts = new Set<string>()

    for (const item of allItems) {
      for (const dept of item.departments ?? []) {
        uniqueDepts.add(dept)
      }
    }

    if (uniqueDepts.size > 0) return uniqueDepts.size

    // Fallback to active mission assignees if docs are unscoped
    const activeAssignees = new Set<string>()

    for (const m of missionsData?.missions ?? []) {
      for (const a of m.assignments) {
        if (a.status === 'in_progress' || a.status === 'submitted') activeAssignees.add(a.assignee)
      }
    }

    return activeAssignees.size
  }, [allItems, missionsData])

  const latestDocTitle = allItems[0] ? getCurrentVersion(allItems[0])?.title ?? 'Untitled' : 'No docs yet'

  const memoryGroups = useMemo(() => {
    const q = query.trim().toLowerCase()

    const matches = allItems.filter(item => {
      if (!q) return true
      const ver = getCurrentVersion(item)

      return (ver?.title ?? '').toLowerCase().includes(q) || (ver?.content ?? '').toLowerCase().includes(q)
    })

    const groups: Record<string, LibraryItem[]> = {
      'Team & Executive': [],
      'Finance & Billing': [],
      'Delivery & Writing': [],
      'Operations & Engineering': []
    }

    for (const item of matches) {
      const depts = item.departments ?? []

      if (depts.some(d => d === 'finance-back-office')) groups['Finance & Billing'].push(item)
      else if (depts.some(d => d === 'nash' || d === 'miku' || d === 'sales-revenue-ops')) groups['Team & Executive'].push(item)
      else if (depts.some(d => d === 'marketing' || d === 'delivery-client-ops' || d === 'client-success')) groups['Delivery & Writing'].push(item)
      else groups['Operations & Engineering'].push(item)
    }

    return Object.entries(groups).filter(([, list]) => list.length > 0)
  }, [allItems, query])

  function startCreate() {
    setMode('create')
    setPreviewInEdit(false)
    setConfirmDelete(false)
    setStatusNote('')
    setTitle('')
    setKind('artifact')
    setContent('# Summary\n\nWrite agent output or SOP documentation in **Markdown**.\n\n- Key finding 1\n- Key finding 2\n')
    setEngagementId('')
    setDepartments(agentFilter !== 'all' ? [agentFilter] : [])
  }

  function startEdit(item: LibraryItem, baseVersion?: LibraryVersion) {
    const ver = baseVersion ?? getCurrentVersion(item)

    setSelectedId(item.id)
    setMode('edit')
    setPreviewInEdit(false)
    setConfirmDelete(false)
    setStatusNote('')
    setTitle(ver?.title ?? '')
    setKind(ver?.kind ?? 'artifact')
    setContent(ver?.content ?? '')
    setEngagementId(item.engagementId ?? '')
    setDepartments(item.departments ?? [])
  }

  function toggleDepartment(id: string) {
    setDepartments(prev => (prev.includes(id) ? prev.filter(d => d !== id) : [...prev, id]))
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    if (busy || !title.trim() || !content.trim()) return
    setBusy(true)
    setError('')
    setStatusNote('')

    try {
      const command =
        mode === 'create'
          ? {
              action: 'create',
              engagementId: engagementId || null,
              title: title.trim(),
              kind,
              content: content.trim(),
              departments
            }
          : {
              action: 'save',
              id: selectedItem!.id,
              expectedVersion: selectedItem!.currentVersion,
              title: title.trim(),
              kind,
              content: content.trim(),
              departments
            }

      const data = await requestLibrary(command)

      if (mode === 'create' && data.items.length > 0) {
        const newest = [...data.items].sort(
          (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        )[0]

        if (newest) setSelectedId(newest.id)
      }

      setMode('view')
      setStatusNote(mode === 'create' ? 'Document created.' : 'New version saved.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save document.')
    } finally {
      setBusy(false)
    }
  }

  async function handleRestore(item: LibraryItem, version: number) {
    if (busy) return
    setBusy(true)
    setError('')
    setStatusNote('')

    try {
      await requestLibrary({
        action: 'restore',
        id: item.id,
        expectedVersion: item.currentVersion,
        version
      })
      setStatusNote(`Restored v${version} as current version.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not restore version.')
    } finally {
      setBusy(false)
    }
  }

  function handleDelete(item: LibraryItem) {
    setArchivedIds(prev => (prev.includes(item.id) ? prev : [...prev, item.id]))
    setConfirmDelete(false)
    setMode('view')
    setStatusNote('Document removed from workspace view (versioned audit history preserved).')

    if (selectedId === item.id) {
      const next = allItems.find(i => i.id !== item.id)

      setSelectedId(next?.id ?? null)
    }
  }

  return (
    <div className='mc-studio-view'>
      <header className='mc-studio-head'>
        <div>
          <span className='mc-studio-eyebrow'>AGENTOS · KNOWLEDGE &amp; ARTIFACTS</span>
          <h2>Agent Output / Library.</h2>
        </div>
        <div className='mc-studio-head-actions'>
          <div className='mc-live-filter-pills' role='tablist' aria-label='Knowledge view mode'>
            <button
              type='button'
              role='tab'
              aria-selected={viewMode === 'library'}
              onClick={() => setViewMode('library')}
            >
              Library
            </button>
            <button
              type='button'
              role='tab'
              aria-selected={viewMode === 'memory'}
              onClick={() => setViewMode('memory')}
            >
              Agent Memory
            </button>
          </div>
          {viewMode === 'memory' && (
            <button
              type='button'
              className='mc-btn-ghost'
              aria-pressed={memoryPaused}
              onClick={toggleMemoryPaused}
            >
              {memoryPaused ? 'Resume memory' : 'Pause memory'}
            </button>
          )}
          {archivedIds.length > 0 && (
            <button
              type='button'
              className='mc-btn-ghost'
              onClick={() => {
                setArchivedIds([])
                setStatusNote('Restored hidden documents to view.')
              }}
            >
              <RotateCcw size={14} aria-hidden='true' />
              Restore ({archivedIds.length})
            </button>
          )}
          <button type='button' className='mc-btn-primary' onClick={startCreate}>
            <Plus size={15} aria-hidden='true' />+ New Doc
          </button>
        </div>
      </header>

      <section className='mc-studio-kpis' aria-label='Library summary'>
        <article className='mc-studio-kpi' data-tone='accent'>
          <div className='mc-studio-kpi-top'>
            <span>Total Docs</span>
            <FileText size={16} aria-hidden='true' />
          </div>
          <strong>{totalDocs}</strong>
          <small>{snapshot?.engagements.length ?? 0} client engagements indexed</small>
        </article>

        <article className='mc-studio-kpi' data-tone='ok'>
          <div className='mc-studio-kpi-top'>
            <span>Agents Writing</span>
            <Users size={16} aria-hidden='true' />
          </div>
          <strong>{agentsWritingCount}</strong>
          <small>Departments contributing to memory</small>
        </article>

        <article className='mc-studio-kpi' data-tone='warn'>
          <div className='mc-studio-kpi-top'>
            <span>Latest Doc</span>
            <Sparkles size={16} aria-hidden='true' />
          </div>
          <strong className='mc-studio-kpi-title' title={latestDocTitle}>
            {latestDocTitle}
          </strong>
          <small>{allItems[0] ? `Updated ${relativeTimeShort(allItems[0].updatedAt)}` : 'Create your first output'}</small>
        </article>
      </section>

      {error && (
        <p className='mc-live-alert' role='alert'>
          {error}
        </p>
      )}
      {statusNote && (
        <p className='mc-studio-notice' role='status'>
          {statusNote}
        </p>
      )}

      {viewMode === 'memory' ? (
        <section className='mc-memory-groups' aria-label='Agent Memory'>
          <div className='mc-content-search'>
            <Search size={14} aria-hidden='true' />
            <input
              type='search'
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder='Search memories…'
              aria-label='Search memories'
            />
          </div>
          {memoryGroups.length === 0 ? (
            <p className='mc-note'>No matching memories found.</p>
          ) : (
            memoryGroups.map(([groupName, items]) => (
              <div key={groupName} className='mc-memory-group'>
                <span className='aos-eyebrow'>{groupName} ({items.length})</span>
                {items.map(item => {
                  const ver = getCurrentVersion(item)
                  const badge = getPublicationBadge(item as LibraryItemWithMeta, ver)
                  const isNew = Date.now() - Date.parse(item.updatedAt) <= 48 * 3_600_000

                  return (
                    <button
                      key={item.id}
                      type='button'
                      className='mc-memory-row'
                      onClick={() => {
                        setSelectedId(item.id)
                        setMode('view')
                        setViewMode('library')
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ display: 'block', fontSize: '0.88rem' }}>{ver?.title || 'Untitled'}</strong>
                        <span style={{ fontSize: '0.75rem', color: 'var(--mc-muted)' }}>
                          {badge.label}
                          {item.departments.length > 0 ? ` · ${deptLabel(item.departments[0])}` : ''} ·{' '}
                          {new Date(item.updatedAt).toLocaleDateString()}
                        </span>
                      </div>
                      {isNew && <span className='mc-pill' data-tone='accent'>New</span>}
                    </button>
                  )
                })}
              </div>
            ))
          )}
        </section>
      ) : (
        <div className='mc-content-split'>
        <aside className='mc-content-sidebar' aria-label='Document filters and list'>
          <div className='mc-content-search'>
            <Search size={14} aria-hidden='true' />
            <input
              type='search'
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder='Search docs or agents…'
              aria-label='Search documents'
            />
          </div>

          <div className='mc-agent-pills' role='group' aria-label='Filter by agent department'>
            <button
              type='button'
              className='mc-filter-pill'
              aria-pressed={agentFilter === 'all'}
              onClick={() => setAgentFilter('all')}
            >
              ALL ({allItems.length})
            </button>
            {missionAssignees.map(assignee => {
              const count = allItems.filter(i => (i.departments ?? []).includes(assignee.id)).length

              return (
                <button
                  key={assignee.id}
                  type='button'
                  className='mc-filter-pill'
                  aria-pressed={agentFilter === assignee.id}
                  onClick={() => setAgentFilter(assignee.id)}
                >
                  {assignee.department}
                  {count > 0 ? ` (${count})` : ''}
                </button>
              )
            })}
          </div>

          <div className='mc-doc-list'>
            {loading && <p className='mc-note'>Loading library…</p>}
            {!loading && filteredItems.length === 0 && (
              <div className='mc-doc-empty'>
                <p className='mc-note'>No documents match this filter.</p>
                <button type='button' className='mc-btn-secondary' onClick={startCreate}>
                  + Create doc
                </button>
              </div>
            )}
            {filteredItems.map(item => {
              const ver = getCurrentVersion(item)
              const badge = getPublicationBadge(item, ver)
              const active = mode !== 'create' && selectedItem?.id === item.id

              return (
                <button
                  key={item.id}
                  type='button'
                  className={active ? 'mc-doc-card is-active' : 'mc-doc-card'}
                  onClick={() => {
                    setSelectedId(item.id)
                    setMode('view')
                    setConfirmDelete(false)
                    setExpandedLongForm(false)
                  }}
                >
                  <div className='mc-doc-card-head'>
                    <span className='mc-doc-kind'>{ver?.kind.toUpperCase() ?? 'DOC'}</span>
                    <span className='mc-pill' data-tone={badge.tone}>
                      {badge.label}
                    </span>
                    <span className='mc-doc-ver'>v{item.currentVersion}</span>
                  </div>
                  <strong>{ver?.title ?? 'Untitled'}</strong>
                  <div className='mc-doc-card-meta'>
                    <span>
                      {item.departments.length > 0
                        ? item.departments.map(deptLabel).slice(0, 2).join(', ')
                        : 'All agents'}
                    </span>
                    <span>{relativeTimeShort(item.updatedAt)}</span>
                  </div>
                </button>
              )
            })}
          </div>
        </aside>

        <section className='mc-content-reader' aria-label='Document reader and editor'>
          {mode === 'view' && selectedItem && selectedVersion && (() => {
            const selectedBadge = getPublicationBadge(selectedItem, selectedVersion)
            const charCount = selectedVersion.content.length
            const isLongForm = charCount > 3000

            return (
              <>
                <div className='mc-reader-head'>
                  <div>
                    <div className='mc-reader-badges'>
                      <span className='mc-doc-kind'>{selectedVersion.kind.toUpperCase()}</span>
                      <span className='mc-pill' data-tone={selectedBadge.tone}>
                        {selectedBadge.label}
                      </span>
                      <span className='mc-doc-ver'>v{selectedItem.currentVersion}</span>
                      {selectedItem.departments.map(d => (
                        <span key={d} className='mc-pill mc-pill-subtle'>
                          {deptLabel(d)}
                        </span>
                      ))}
                    </div>
                    <h3>{selectedVersion.title}</h3>
                    <p className='mc-note'>
                      Updated {relativeTimeShort(selectedItem.updatedAt)} ·{' '}
                      {selectedItem.engagementId
                        ? snapshot?.engagements.find(e => e.id === selectedItem.engagementId)?.client ?? 'Engagement'
                        : 'Global continuity memory'}{' '}
                      · {charCount.toLocaleString()} chars (~{estimateReadMinutes(charCount)} min read)
                    </p>
                  </div>

                  <div className='mc-reader-actions'>
                    {isLongForm && (
                      <button
                        type='button'
                        className='mc-btn-ghost'
                        onClick={() => setExpandedLongForm(v => !v)}
                      >
                        {expandedLongForm ? 'Scrollable frame' : 'Expand full'}
                      </button>
                    )}
                    <button type='button' className='mc-btn-secondary' onClick={() => startEdit(selectedItem)}>
                      <Pencil size={14} aria-hidden='true' /> Edit
                    </button>
                    <button
                      type='button'
                      className='mc-btn-primary'
                      onClick={() => startEdit(selectedItem, selectedVersion)}
                    >
                      <History size={14} aria-hidden='true' /> New Version
                    </button>
                    {!confirmDelete ? (
                      <button
                        type='button'
                        className='mc-btn-ghost mc-btn-danger'
                        onClick={() => setConfirmDelete(true)}
                      >
                        <Trash2 size={14} aria-hidden='true' /> Delete
                      </button>
                    ) : (
                      <span className='mc-delete-confirm'>
                        <button
                          type='button'
                          className='mc-btn-primary mc-btn-danger-solid'
                          onClick={() => handleDelete(selectedItem)}
                        >
                          Confirm Delete
                        </button>
                        <button type='button' className='mc-btn-ghost' onClick={() => setConfirmDelete(false)}>
                          Cancel
                        </button>
                      </span>
                    )}
                  </div>
                </div>

                <div
                  className='mc-reader-body'
                  style={{
                    overflowWrap: 'anywhere',
                    wordBreak: 'break-word',
                    ...(isLongForm && !expandedLongForm
                      ? { maxHeight: '62vh', overflowY: 'auto', paddingRight: '8px' }
                      : {})
                  }}
                >
                  <MarkdownView content={selectedVersion.content} />
                </div>

                {selectedItem.versions.length > 1 && (
                  <div className='mc-reader-history'>
                    <h4>Version history ({selectedItem.versions.length})</h4>
                    <div className='mc-reader-history-list'>
                      {selectedItem.versions.map(v => (
                        <div key={v.version} className='mc-reader-history-row'>
                          <span>
                            <strong>v{v.version}</strong> · {v.title} · {relativeTimeShort(v.createdAt)}
                            {v.version === selectedItem.currentVersion && ' (Current)'}
                          </span>
                          <div className='mc-reader-history-btns'>
                            <button
                              type='button'
                              className='mc-btn-ghost'
                              onClick={() => startEdit(selectedItem, v)}
                            >
                              Edit from v{v.version}
                            </button>
                            {v.version !== selectedItem.currentVersion && (
                              <button
                                type='button'
                                className='mc-btn-secondary'
                                disabled={busy}
                                onClick={() => void handleRestore(selectedItem, v.version)}
                              >
                                Restore
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )
          })()}

          {mode === 'view' && !selectedItem && (
            <div className='mc-reader-empty'>
              <FileText size={28} aria-hidden='true' />
              <h3>Select a document or create one</h3>
              <p className='mc-note'>
                Agent outputs, SOPs, and client briefs live here with full version history.
              </p>
              <button type='button' className='mc-btn-primary' onClick={startCreate}>
                + New Doc
              </button>
            </div>
          )}

          {(mode === 'edit' || mode === 'create') && (
            <form className='mc-doc-editor' onSubmit={e => void handleSave(e)}>
              <div className='mc-editor-head'>
                <h3>{mode === 'create' ? 'New Agent Document' : `New Version (v${(selectedItem?.currentVersion ?? 0) + 1})`}</h3>
                <div className='mc-editor-head-actions'>
                  <button
                    type='button'
                    className='mc-btn-ghost'
                    onClick={() => setPreviewInEdit(p => !p)}
                  >
                    {previewInEdit ? 'Write' : 'Preview Markdown'}
                  </button>
                  <button type='button' className='mc-btn-ghost' onClick={() => setMode('view')}>
                    Cancel
                  </button>
                  <button type='submit' className='mc-btn-primary' disabled={busy || !title.trim() || !content.trim()}>
                    {busy ? 'Saving…' : mode === 'create' ? 'Save Doc' : 'Save New Version'}
                  </button>
                </div>
              </div>

              <div className='mc-editor-fields'>
                <label>
                  Title
                  <input
                    required
                    maxLength={200}
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                    placeholder='e.g. Q4 Client Onboarding Playbook'
                  />
                </label>

                <label>
                  Kind
                  <select value={kind} onChange={e => setKind(e.target.value as 'sop' | 'artifact')}>
                    <option value='artifact'>Artifact</option>
                    <option value='sop'>SOP</option>
                  </select>
                </label>

                <label>
                  Engagement Scope
                  <select
                    value={engagementId}
                    disabled={mode === 'edit'}
                    onChange={e => setEngagementId(e.target.value)}
                  >
                    <option value=''>All engagements (global)</option>
                    {(snapshot?.engagements ?? []).map(eng => (
                      <option key={eng.id} value={eng.id}>
                        {eng.client} · {eng.project}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className='mc-editor-depts'>
                <span>Departments</span>
                <div className='mc-agent-pills'>
                  {missionAssignees.map(a => (
                    <button
                      key={a.id}
                      type='button'
                      className='mc-filter-pill'
                      aria-pressed={departments.includes(a.id)}
                      onClick={() => toggleDepartment(a.id)}
                    >
                      {a.department}
                    </button>
                  ))}
                </div>
              </div>

              {previewInEdit ? (
                <div className='mc-editor-preview'>
                  <MarkdownView content={content} />
                </div>
              ) : (
                <label className='mc-editor-textarea-wrap'>
                  <span>
                    Markdown Content ({content.length.toLocaleString()} / 16,000 chars)
                  </span>
                  <textarea
                    required
                    rows={14}
                    maxLength={16000}
                    value={content}
                    onChange={e => setContent(e.target.value)}
                    placeholder='# Heading\n\nWrite **bold**, `inline code`, lists, or ```code blocks```...'
                  />
                </label>
              )}
            </form>
          )}
        </section>
      </div>
      )}
    </div>
  )
}
