'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'

import { FileText, Pencil, Plus, Search, Trash2 } from 'lucide-react'

import { relativeTimeShort } from '@/lib/mission-control/agentos-metrics'
import type { LibraryItem, LibrarySnapshot, LibraryVersion } from '@/lib/mission-control/library'
import { missionAssignees } from '@/lib/mission-control/missions'
import { getSupabase } from '@/lib/supabase'

import { AgentMemoryRail } from '../components/agent-memory'
import { MarkdownView } from '../components/markdown-view'
import type { McViewProps } from '../mc-view-types'
import { useMissionControl } from '../mission-control-context'
import './setup-views.css'

type KnowledgeTab = 'documents' | 'memory'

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
  const hasOwnerMeta = item.source === 'owner' || item.publishedBy === 'owner' || item.author === 'owner'

  if (hasOwnerMeta) return { label: 'Owner SOP', tone: 'ok' }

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

  if (version?.kind === 'sop') return { label: 'Owner SOP', tone: 'ok' }

  return item.departments.length > 0
    ? { label: 'Agent-published', tone: 'accent' }
    : { label: 'Owner SOP', tone: 'ok' }
}

function deptLabel(id: string) {
  return missionAssignees.find(a => a.id === id)?.department || id
}

function getCurrentVersion(item: LibraryItem): LibraryVersion | undefined {
  return item.versions.find(v => v.version === item.currentVersion) ?? item.versions[0]
}

export function KnowledgeView(props: McViewProps) {
  void props
  const { missionsData } = useMissionControl()
  const [tab, setTab] = useState<KnowledgeTab>('documents')
  const [snapshot, setSnapshot] = useState<LibrarySnapshot | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)

  const [agentFilter, setAgentFilter] = useState<string>('all')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)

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

    if (!response.ok) throw new Error(data.error || 'Library unavailable.')

    setSnapshot(data as LibrarySnapshot)
    setError('')

    return data as LibrarySnapshot
  }, [])

  useEffect(() => {
    let active = true

    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads on mount; state changes once request answers
    void requestLibrary()
      .then(data => {
        if (active && data.items.length > 0) setSelectedId(prev => prev ?? data.items[0].id)
      })
      .catch(cause => {
        if (active) setError(cause instanceof Error ? cause.message : 'Library unavailable.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [requestLibrary])

  const allItems = useMemo(
    () => [...(snapshot?.items ?? [])].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()),
    [snapshot]
  )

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
  const memoryRefreshKey = missionsData?.missions.map(m => `${m.id}:${m.version}`).join(',') ?? ''

  function startCreate() {
    setTab('documents')
    setMode('create')
    setPreviewInEdit(false)
    setConfirmDelete(false)
    setNotice('')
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
    setNotice('')
    setTitle(ver?.title ?? '')
    setKind(ver?.kind ?? 'artifact')
    setContent(ver?.content ?? '')
    setEngagementId(item.engagementId ?? '')
    setDepartments(item.departments ?? [])
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault()
    if (busy || !title.trim() || !content.trim()) return
    setBusy(true)
    setError('')
    setNotice('')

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
      setNotice(mode === 'create' ? 'Document created.' : 'New version saved.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save document.')
    } finally {
      setBusy(false)
    }
  }

  async function handleRestore(item: LibraryItem, version: number) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')

    try {
      await requestLibrary({ action: 'restore', id: item.id, expectedVersion: item.currentVersion, version })
      setNotice(`Restored v${version} as current version.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not restore version.')
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(item: LibraryItem) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')

    try {
      const data = await requestLibrary({ action: 'archive', id: item.id })

      setConfirmDelete(false)
      setMode('view')
      setNotice('Document archived with version history preserved.')

      if (selectedId === item.id) {
        const next = data.items.find(i => i.id !== item.id) ?? data.items[0]

        setSelectedId(next?.id ?? null)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not archive document.')
    } finally {
      setBusy(false)
    }
  }

  const latestTitle = allItems[0] ? getCurrentVersion(allItems[0])?.title ?? 'Untitled' : 'No documents yet'

  return (
    <section className='mc-v2-page' aria-label='Knowledge workspace'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>Set up</span>
          <h1>Knowledge</h1>
          <p>
            {allItems.length} {allItems.length === 1 ? 'document' : 'documents'}. Latest: {latestTitle}.
          </p>
        </div>
        <button type='button' className='mc-v2-btn is-primary' onClick={startCreate}>
          <Plus size={15} aria-hidden='true' /> New document
        </button>
      </header>

      <div className='mc-v2-tabs' role='tablist' aria-label='Knowledge sections'>
        <button
          type='button'
          role='tab'
          className='mc-v2-tab'
          aria-selected={tab === 'documents'}
          onClick={() => setTab('documents')}
        >
          Documents ({allItems.length})
        </button>
        <button
          type='button'
          role='tab'
          className='mc-v2-tab'
          aria-selected={tab === 'memory'}
          onClick={() => setTab('memory')}
        >
          Agent memory
        </button>
      </div>

      {error && (
        <p className='mc-setup-alert' role='alert'>
          {error}
        </p>
      )}
      {notice && (
        <p className='mc-setup-notice' role='status'>
          {notice}
        </p>
      )}

      {tab === 'documents' && (
        <div className='mc-v2-page'>
          <div className='mc-v2-card'>
            <div className='mc-v2-card-head'>
              <h2>Knowledge sources</h2>
              <div className='mc-setup-toolbar'>
                <div style={{ position: 'relative', minWidth: 200 }}>
                  <Search
                    size={14}
                    aria-hidden='true'
                    style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--mc-muted)' }}
                  />
                  <input
                    className='mc-setup-input'
                    type='search'
                    style={{ paddingLeft: 32 }}
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    placeholder='Search documents'
                    aria-label='Search documents'
                  />
                </div>
                <select
                  className='mc-setup-select'
                  style={{ width: 'auto', minWidth: 180 }}
                  value={agentFilter}
                  aria-label='Filter by department'
                  onChange={e => setAgentFilter(e.target.value)}
                >
                  <option value='all'>All sources ({allItems.length})</option>
                  {missionAssignees.map(assignee => (
                    <option key={assignee.id} value={assignee.id}>
                      {assignee.department}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {loading ? (
              <p className='mc-v2-note'>Loading library...</p>
            ) : filteredItems.length === 0 ? (
              <div className='mc-v2-empty'>
                <strong>No matching knowledge sources</strong>
                <p>Create an Owner SOP or let agents publish mission artifacts into the shared library.</p>
                <button type='button' className='mc-v2-btn is-sm' onClick={startCreate}>
                  New document
                </button>
              </div>
            ) : (
              <div className='mc-v2-table-wrap'>
                <table className='mc-v2-table'>
                  <thead>
                    <tr>
                      <th scope='col'>Title</th>
                      <th scope='col'>Source</th>
                      <th scope='col'>Kind</th>
                      <th scope='col'>Scope</th>
                      <th scope='col'>Version</th>
                      <th scope='col'>Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredItems.map(item => {
                      const ver = getCurrentVersion(item)
                      const badge = getPublicationBadge(item as LibraryItemWithMeta, ver)
                      const active = mode !== 'create' && selectedItem?.id === item.id

                      const scopeLabel = item.engagementId
                        ? snapshot?.engagements.find(e => e.id === item.engagementId)?.client ?? 'Engagement'
                        : 'Global'

                      return (
                        <tr
                          key={item.id}
                          className={`mc-setup-table-row${active ? ' is-active' : ''}`}
                          onClick={() => {
                            setSelectedId(item.id)
                            setMode('view')
                            setConfirmDelete(false)
                            setExpandedLongForm(false)
                          }}
                        >
                          <td>
                            <strong>{ver?.title ?? 'Untitled'}</strong>
                          </td>
                          <td>
                            <span className='mc-v2-pill' data-tone={badge.tone === 'ok' ? 'good' : 'accent'}>
                              {badge.label}
                            </span>
                          </td>
                          <td>{(ver?.kind ?? 'artifact').toUpperCase()}</td>
                          <td>{scopeLabel}</td>
                          <td className='mc-setup-mono'>v{item.currentVersion}</td>
                          <td>
                            <time dateTime={item.updatedAt}>{relativeTimeShort(item.updatedAt)}</time>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className='mc-v2-card'>
            {mode === 'view' && selectedItem && selectedVersion && (() => {
              const badge = getPublicationBadge(selectedItem, selectedVersion)
              const isLongForm = selectedVersion.content.length > 3000

              return (
                <>
                  <div className='mc-v2-card-head'>
                    <div style={{ display: 'grid', gap: 6 }}>
                      <div className='mc-setup-chips'>
                        <span className='mc-v2-pill'>{selectedVersion.kind.toUpperCase()}</span>
                        <span className='mc-v2-pill' data-tone={badge.tone === 'ok' ? 'good' : 'accent'}>
                          {badge.label}
                        </span>
                        <span className='mc-v2-pill'>v{selectedItem.currentVersion}</span>
                        {selectedItem.departments.map(dept => (
                          <span key={dept} className='mc-v2-pill'>
                            {deptLabel(dept)}
                          </span>
                        ))}
                      </div>
                      <h2>{selectedVersion.title}</h2>
                    </div>

                    <div className='mc-setup-toolbar'>
                      {isLongForm && (
                        <button
                          type='button'
                          className='mc-v2-btn is-sm is-ghost'
                          onClick={() => setExpandedLongForm(v => !v)}
                        >
                          {expandedLongForm ? 'Compact frame' : 'Expand full'}
                        </button>
                      )}
                      <button type='button' className='mc-v2-btn is-sm' onClick={() => startEdit(selectedItem)}>
                        <Pencil size={13} aria-hidden='true' /> Edit
                      </button>
                      {!confirmDelete ? (
                        <button
                          type='button'
                          className='mc-v2-btn is-sm is-danger'
                          onClick={() => setConfirmDelete(true)}
                        >
                          <Trash2 size={13} aria-hidden='true' /> Delete
                        </button>
                      ) : (
                        <>
                          <button
                            type='button'
                            className='mc-v2-btn is-sm is-danger'
                            disabled={busy}
                            onClick={() => void handleDelete(selectedItem)}
                          >
                            {busy ? 'Archiving...' : 'Confirm delete'}
                          </button>
                          <button
                            type='button'
                            className='mc-v2-btn is-sm'
                            disabled={busy}
                            onClick={() => setConfirmDelete(false)}
                          >
                            Cancel
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className={`mc-setup-md-frame${isLongForm && !expandedLongForm ? ' is-capped' : ''}`}>
                    <MarkdownView content={selectedVersion.content} />
                  </div>

                  {selectedItem.versions.length > 1 && (
                    <div style={{ display: 'grid', gap: 8 }}>
                      <h3>Version history ({selectedItem.versions.length})</h3>
                      <div className='mc-v2-table-wrap'>
                        <table className='mc-v2-table'>
                          <tbody>
                            {selectedItem.versions.map(v => (
                              <tr key={v.version}>
                                <td className='mc-setup-mono'>v{v.version}</td>
                                <td>
                                  <strong>{v.title}</strong>
                                  {v.version === selectedItem.currentVersion ? ' (current)' : ''}
                                </td>
                                <td>{relativeTimeShort(v.createdAt)}</td>
                                <td style={{ textAlign: 'right' }}>
                                  <div className='mc-setup-toolbar' style={{ justifyContent: 'flex-end' }}>
                                    <button
                                      type='button'
                                      className='mc-v2-btn is-sm is-ghost'
                                      onClick={() => startEdit(selectedItem, v)}
                                    >
                                      Edit from v{v.version}
                                    </button>
                                    {v.version !== selectedItem.currentVersion && (
                                      <button
                                        type='button'
                                        className='mc-v2-btn is-sm'
                                        disabled={busy}
                                        onClick={() => void handleRestore(selectedItem, v.version)}
                                      >
                                        Restore
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )
            })()}

            {mode === 'view' && !selectedItem && (
              <div className='mc-v2-empty'>
                <FileText size={20} aria-hidden='true' />
                <strong>Select a document to preview</strong>
                <p>Owner SOPs and agent-published Markdown artifacts render here with full version history.</p>
              </div>
            )}

            {(mode === 'edit' || mode === 'create') && (
              <form onSubmit={event => void handleSave(event)} style={{ display: 'grid', gap: 14 }}>
                <div className='mc-v2-card-head'>
                  <h2>{mode === 'create' ? 'New knowledge document' : `New version (v${(selectedItem?.currentVersion ?? 0) + 1})`}</h2>
                  <div className='mc-setup-toolbar'>
                    <button type='button' className='mc-v2-btn is-sm' onClick={() => setPreviewInEdit(p => !p)}>
                      {previewInEdit ? 'Write' : 'Preview Markdown'}
                    </button>
                    <button type='button' className='mc-v2-btn is-sm is-ghost' onClick={() => setMode('view')}>
                      Cancel
                    </button>
                    <button
                      type='submit'
                      className='mc-v2-btn is-sm is-primary'
                      disabled={busy || !title.trim() || !content.trim()}
                    >
                      {busy ? 'Saving...' : mode === 'create' ? 'Save document' : 'Save new version'}
                    </button>
                  </div>
                </div>

                <div className='mc-v2-grid-3'>
                  <label className='mc-setup-field'>
                    Title
                    <input
                      className='mc-setup-input'
                      required
                      maxLength={200}
                      value={title}
                      onChange={e => setTitle(e.target.value)}
                      placeholder='Client onboarding playbook'
                    />
                  </label>
                  <label className='mc-setup-field'>
                    Kind
                    <select
                      className='mc-setup-select'
                      value={kind}
                      onChange={e => setKind(e.target.value as 'sop' | 'artifact')}
                    >
                      <option value='artifact'>Artifact</option>
                      <option value='sop'>Owner SOP</option>
                    </select>
                  </label>
                  <label className='mc-setup-field'>
                    Engagement scope
                    <select
                      className='mc-setup-select'
                      value={engagementId}
                      disabled={mode === 'edit'}
                      onChange={e => setEngagementId(e.target.value)}
                    >
                      <option value=''>Global (all engagements)</option>
                      {(snapshot?.engagements ?? []).map(eng => (
                        <option key={eng.id} value={eng.id}>
                          {eng.client} - {eng.project}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className='mc-setup-field'>
                  <span>Departments</span>
                  <div className='mc-setup-chips'>
                    {missionAssignees.map(assignee => (
                      <button
                        key={assignee.id}
                        type='button'
                        className='mc-setup-chip'
                        aria-pressed={departments.includes(assignee.id)}
                        onClick={() =>
                          setDepartments(prev =>
                            prev.includes(assignee.id) ? prev.filter(id => id !== assignee.id) : [...prev, assignee.id]
                          )
                        }
                      >
                        {assignee.department}
                      </button>
                    ))}
                  </div>
                </div>

                {previewInEdit ? (
                  <div className='mc-setup-md-frame'>
                    <MarkdownView content={content} />
                  </div>
                ) : (
                  <label className='mc-setup-field'>
                    Markdown content ({content.length.toLocaleString()} / 16,000 chars)
                    <textarea
                      className='mc-setup-textarea'
                      required
                      rows={12}
                      maxLength={16000}
                      value={content}
                      onChange={e => setContent(e.target.value)}
                    />
                  </label>
                )}
              </form>
            )}
          </div>
        </div>
      )}

      {tab === 'memory' && (
        <div className='mc-v2-card'>
          <div className='mc-v2-card-head'>
            <div>
              <h2>Learned agent memories</h2>
              <p className='mc-v2-note'>Durable facts kept across missions from accepted agent proposals.</p>
            </div>
            <button type='button' className='mc-v2-btn is-sm' onClick={() => setTab('documents')}>
              Back to documents
            </button>
          </div>
          <AgentMemoryRail engagements={missionsData?.engagements ?? []} refreshKey={memoryRefreshKey} />
        </div>
      )}
    </section>
  )
}
