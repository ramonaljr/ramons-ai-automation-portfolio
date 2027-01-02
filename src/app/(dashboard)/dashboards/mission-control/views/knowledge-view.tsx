'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'

import { FileText, Pencil, Plus, Trash2 } from 'lucide-react'

import { relativeTimeShort } from '@/lib/mission-control/agentos-metrics'
import type { LibraryItem, LibrarySnapshot, LibraryVersion } from '@/lib/mission-control/library'
import { missionAssignees } from '@/lib/mission-control/missions'
import { tabFor, type TabOf } from '@/lib/mission-control/views'
import { getSupabase } from '@/lib/supabase'

import { AgentMemoryRail } from '../components/agent-memory'
import { MarkdownView } from '../components/markdown-view'
import { MemoryLayersPanel } from '../components/memory-layers-panel'
import { emitMcToast, McPillTabs, McSearchField } from '../components/tokari-ui'
import { useMemories } from '../components/use-memories'
import type { McViewProps } from '../mc-view-types'
import { useMissionControl } from '../mission-control-context'
import { AGENCY_TEMPLATES, KnowledgePrompts } from './knowledge-prompts'
import './setup-views.css'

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

  if (hasAgentMeta) {
    return { label: 'Agent-published', tone: 'accent' }
  }

  if (version?.kind === 'artifact' || (item.departments.length > 0 && version?.kind !== 'sop')) {
    return { label: 'Agent-published', tone: 'accent' }
  }

  if (version?.kind === 'sop') return { label: 'Owner SOP', tone: 'ok' }

  return { label: 'Owner SOP', tone: 'ok' }
}

function deptLabel(id: string) {
  return missionAssignees.find(a => a.id === id)?.department || id
}

function getCurrentVersion(item: LibraryItem): LibraryVersion | undefined {
  return item.versions.find(v => v.version === item.currentVersion) ?? item.versions[0]
}

export function KnowledgeView({ onNavigate, onOpenWorkflow, tab: openTab, onTabChange }: McViewProps) {
  const { missionsData, roster } = useMissionControl()
  const tab = tabFor('knowledge', openTab)
  const [snapshot, setSnapshot] = useState<LibrarySnapshot | null>(null)
  const [error, setError] = useState('')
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

  const memoryRefreshKey = missionsData?.missions.map(m => `${m.id}:${m.version}`).join(',') ?? ''
  const { memories } = useMemories(memoryRefreshKey)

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

  const kpis = useMemo(() => {
    let ownerSops = 0
    let agentArtifacts = 0

    for (const item of allItems) {
      const badge = getPublicationBadge(item as LibraryItemWithMeta, getCurrentVersion(item))

      if (badge.label === 'Owner SOP') ownerSops += 1
      else agentArtifacts += 1
    }

    const learnedMemories = memories.filter(m => m.status === 'active').length

    return { total: allItems.length, ownerSops, agentArtifacts, learnedMemories }
  }, [allItems, memories])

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

  function startCreate() {
    onTabChange('documents')
    setMode('create')
    setPreviewInEdit(false)
    setConfirmDelete(false)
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
      emitMcToast(mode === 'create' ? 'Document created.' : 'New version saved.', 'ok')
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

    try {
      await requestLibrary({ action: 'restore', id: item.id, expectedVersion: item.currentVersion, version })
      emitMcToast(`Restored v${version} as current version.`, 'ok')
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

    try {
      const data = await requestLibrary({ action: 'archive', id: item.id })

      setConfirmDelete(false)
      setMode('view')
      emitMcToast('Document archived with version history preserved.', 'info')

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

      <McPillTabs<TabOf<'knowledge'>>
        layoutId='mc-knowledge-tab'
        ariaLabel='Knowledge sections'
        value={tab}
        onChange={onTabChange}
        tabs={[
          { id: 'documents', label: 'Documents', count: allItems.length },
          { id: 'memory', label: 'Memory', count: kpis.learnedMemories },
          { id: 'briefs', label: 'Agent briefs', count: roster.length },
          { id: 'templates', label: 'Prompt templates', count: AGENCY_TEMPLATES.length }
        ]}
      />

      {(tab === 'documents' || tab === 'memory') && (
        <div className='mc-v2-kpi-grid' aria-label='Knowledge summary metrics'>
          <article className='mc-v2-kpi'>
            <span className='mc-v2-kpi-label'>Documents</span>
            <strong className='mc-v2-kpi-value'>{kpis.total}</strong>
            <span className='mc-v2-kpi-meta'>Versioned Markdown library</span>
          </article>
          <article className='mc-v2-kpi'>
            <span className='mc-v2-kpi-label'>Owner SOPs</span>
            <strong className='mc-v2-kpi-value'>{kpis.ownerSops}</strong>
            <span className='mc-v2-kpi-meta'>Authoritative playbooks</span>
          </article>
          <article className='mc-v2-kpi'>
            <span className='mc-v2-kpi-label'>Agent artifacts</span>
            <strong className='mc-v2-kpi-value'>{kpis.agentArtifacts}</strong>
            <span className='mc-v2-kpi-meta'>Published from missions</span>
          </article>
          <article className='mc-v2-kpi'>
            <span className='mc-v2-kpi-label'>Learned memories</span>
            <strong className='mc-v2-kpi-value'>{kpis.learnedMemories}</strong>
            <span className='mc-v2-kpi-meta'>Active durable facts</span>
          </article>
        </div>
      )}

      {error && (tab === 'documents' || tab === 'memory') && (
        <p className='mc-setup-alert' role='alert'>
          {error}
        </p>
      )}

      {tab === 'documents' && (
        <div className='mc-setup-split is-wide-left'>
          {/* Master List */}
          <div className='mc-v2-card mc-setup-pane'>
            <div className='mc-v2-card-head'>
              <h2>Documents</h2>
              <span className='mc-v2-pill'>{filteredItems.length}</span>
            </div>

            <McSearchField
              value={query}
              onChange={setQuery}
              placeholder='Search title, content, department…'
            />

            <div className='mc-setup-chips' role='group' aria-label='Filter by department'>
              <button
                type='button'
                className='mc-setup-chip'
                aria-pressed={agentFilter === 'all'}
                onClick={() => setAgentFilter('all')}
              >
                All
              </button>
              {missionAssignees.map(assignee => (
                <button
                  key={assignee.id}
                  type='button'
                  className='mc-setup-chip'
                  aria-pressed={agentFilter === assignee.id}
                  onClick={() => setAgentFilter(prev => (prev === assignee.id ? 'all' : assignee.id))}
                >
                  {assignee.department}
                </button>
              ))}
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
              <div className='mc-setup-list'>
                {filteredItems.map(item => {
                  const ver = getCurrentVersion(item)
                  const badge = getPublicationBadge(item as LibraryItemWithMeta, ver)
                  const active = mode !== 'create' && selectedItem?.id === item.id

                  const scopeLabel = item.engagementId
                    ? snapshot?.engagements.find(e => e.id === item.engagementId)?.client ?? 'Engagement'
                    : 'Global'

                  return (
                    <button
                      key={item.id}
                      type='button'
                      className={`mc-setup-row${active ? ' is-active' : ''}`}
                      onClick={() => {
                        setSelectedId(item.id)
                        setMode('view')
                        setConfirmDelete(false)
                        setExpandedLongForm(false)
                      }}
                    >
                      <div className='mc-setup-row-top'>
                        <span className='mc-setup-row-title'>{ver?.title ?? 'Untitled'}</span>
                        <span className='mc-v2-pill' data-tone={badge.tone === 'ok' ? 'good' : 'accent'}>
                          {badge.label === 'Owner SOP' ? 'SOP' : 'Agent'}
                        </span>
                      </div>
                      <div className='mc-setup-row-meta'>
                        <span>{scopeLabel}</span>
                        <span className='mc-setup-mono'>v{item.currentVersion}</span>
                        <time dateTime={item.updatedAt}>{relativeTimeShort(item.updatedAt)}</time>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Detail Viewer / Editor */}
          <div className='mc-v2-card mc-setup-pane mc-setup-sticky'>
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
        <MemoryLayersPanel
          engagements={missionsData?.engagements ?? []}
          refreshKey={memoryRefreshKey}
          memoriesSlot={
            <AgentMemoryRail engagements={missionsData?.engagements ?? []} refreshKey={memoryRefreshKey} />
          }
        />
      )}

      {(tab === 'briefs' || tab === 'templates') && (
        <KnowledgePrompts section={tab} onNavigate={onNavigate} onOpenWorkflow={onOpenWorkflow} />
      )}
    </section>
  )
}
