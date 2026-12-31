'use client'

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'

import {
  Activity,
  Bot,
  BriefcaseBusiness,
  CheckSquare,
  Compass,
  CreditCard,
  GitBranch,
  MessageSquare,
  Plus,
  Search,
  Shield,
  SlidersHorizontal,
  Wrench,
  X
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'

import type { ClientDeskSnapshot } from '@/lib/client-desk/pipeline'
import { rememberDashboard } from '@/lib/dashboard-home'
import { DASHBOARDS } from '@/lib/dashboards'
import type { AgentRosterEntry } from '@/lib/mission-control/agents'
import type { Mission } from '@/lib/mission-control/missions'
import { TOOL_REGISTRY } from '@/lib/mission-control/tool-registry'
import type { PipelineSubTab, View } from '@/lib/mission-control/views'

import type { McNavigateOptions } from '../mc-view-types'

type OmniGroup = 'Quick Actions' | 'Pages' | 'Live Missions' | 'Pipeline Leads' | 'Agents' | 'Tools'

type OmniItem = {
  id: string
  group: OmniGroup
  label: string
  hint: string
  searchText: string
  run: () => void
}

function GroupIcon({ group }: { group: OmniGroup }) {
  switch (group) {
    case 'Quick Actions':
      return <Plus size={14} aria-hidden='true' />
    case 'Pages':
      return <Compass size={14} aria-hidden='true' />
    case 'Live Missions':
      return <GitBranch size={14} aria-hidden='true' />
    case 'Pipeline Leads':
      return <BriefcaseBusiness size={14} aria-hidden='true' />
    case 'Agents':
      return <Bot size={14} aria-hidden='true' />
    case 'Tools':
      return <Wrench size={14} aria-hidden='true' />
  }
}

// Words people type for things that live inside a page, so the page still comes up.
const PAGE_KEYWORDS: Partial<Record<View, string>> = {
  tasks: 'missions board kanban',
  knowledge: 'documents sop memory layers',
  prompts: 'agent briefs agency templates',
  automations: 'schedules timers follow-ups n8n',
  integrations: 'connectors webhooks n8n ingest key',
  settings: 'appearance wallpaper runtime limits always-on routing safety workspace'
}

// Tabs that open straight from search.
const PIPELINE_TABS: ReadonlyArray<{ id: PipelineSubTab; label: string; words: string }> = [
  { id: 'leads', label: 'Leads inbox', words: 'new leads enquiries' },
  { id: 'outreach', label: 'Outreach', words: 'follow-ups contacts tracker' },
  { id: 'clients', label: 'Clients', words: 'engagements' },
  { id: 'scorecard', label: 'Scorecard', words: 'daily numbers replies calls' },
  { id: 'upwork', label: 'Upwork log', words: 'proposals connects bids' }
]

const EVENT_TABS: ReadonlyArray<{ view: 'agents' | 'conversations'; id: string; label: string; words: string }> = [
  { view: 'conversations', id: 'inbox', label: 'Inbox', words: 'incoming messages' },
  { view: 'conversations', id: 'outbox', label: 'Outbox', words: 'outgoing messages queued sent' },
  { view: 'agents', id: 'health', label: 'Agent health', words: 'checks' },
  { view: 'agents', id: 'capabilities', label: 'Capabilities', words: 'skills agents can do' },
  { view: 'agents', id: 'workers', label: 'Workers', words: 'persistent worker agents' }
]

const GROUP_ORDER: OmniGroup[] = ['Quick Actions', 'Pages', 'Live Missions', 'Pipeline Leads', 'Agents', 'Tools']

/** Unified Cmd+K omni-search covering Pages, Live Missions, Pipeline Leads, Agents, Tools & Quick Actions. */
export function CommandPalette({
  open,
  onOpenChange,
  views,
  missions,
  leads,
  roster,
  onNavigate,
  onOpenWorkflow,
  onOpenNewMission
}: {
  open: boolean
  onOpenChange: (next: boolean) => void
  views: { id: View; label: string; group?: string }[]
  missions: Mission[]
  leads: ClientDeskSnapshot['leads']
  roster: AgentRosterEntry[]
  onNavigate: (view: View, opts?: McNavigateOptions) => void
  onOpenWorkflow: (missionId: string) => void
  onOpenNewMission: () => void
}) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLUListElement>(null)

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        onOpenChange(!open)
      }
    }

    window.addEventListener('keydown', onKey)

    return () => window.removeEventListener('keydown', onKey)
  }, [open, onOpenChange])

  useEffect(() => {
    if (open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset query when palette opens
      setQuery('')
      setActive(0)
    }
  }, [open])

  const allItems = useMemo<OmniItem[]>(() => {
    const setSessionTab = (key: string, value: string) => {
      try {
        sessionStorage.setItem(key, value)
      } catch {
        // Ignore storage restrictions.
      }
    }

    const actions: OmniItem[] = [
      {
        id: 'action:new-mission',
        group: 'Quick Actions',
        label: 'New mission',
        hint: 'Open mission composer',
        searchText: 'new mission create start task',
        run: onOpenNewMission
      },
      {
        id: 'action:ask-hermes',
        group: 'Quick Actions',
        label: 'Ask Hermes',
        hint: 'Conversations → Ask Hermes',
        searchText: 'ask hermes chat conversations hub engine',
        run: () => {
          setSessionTab('mc-conv-tab', 'ask')
          onNavigate('conversations')
          window.dispatchEvent(new Event('mc-open-ask-hermes'))
        }
      },
      {
        id: 'action:approvals',
        group: 'Quick Actions',
        label: 'Approvals',
        hint: 'Conversations → Approvals',
        searchText: 'approvals approve pending review actions queue',
        run: () => {
          setSessionTab('mc-conv-tab', 'approvals')
          onNavigate('conversations')
          window.dispatchEvent(new Event('mc-open-approvals-tab'))
        }
      },
      {
        id: 'action:governance',
        group: 'Quick Actions',
        label: 'Open Governance',
        hint: 'Agents → Governance & Capital',
        searchText: 'open governance limits kill switch token capital policy',
        run: () => {
          setSessionTab('mc-agents-tab', 'governance')
          onNavigate('agents')
          window.dispatchEvent(new CustomEvent('mc-open-agents-tab', { detail: 'governance' }))
        }
      },
      {
        id: 'action:runs',
        group: 'Quick Actions',
        label: 'Runs',
        hint: 'Analytics → Runs',
        searchText: 'runs telemetry execution logs tokens latency',
        run: () => {
          setSessionTab('mc-analytics-tab', 'runs')
          onNavigate('analytics')
          window.dispatchEvent(new CustomEvent('mc-open-analytics-tab', { detail: 'runs' }))
        }
      },
      {
        id: 'action:spend',
        group: 'Quick Actions',
        label: 'Spend & Subscriptions',
        hint: 'Analytics → Spend & Subscriptions',
        searchText: 'spend subscriptions billing cost budget recurring',
        run: () => {
          setSessionTab('mc-analytics-tab', 'spend')
          onNavigate('analytics')
          window.dispatchEvent(new CustomEvent('mc-open-analytics-tab', { detail: 'spend' }))
        }
      },
      {
        id: 'action:tool-switches',
        group: 'Quick Actions',
        label: 'Tool Switches',
        hint: 'Integrations → Tool Switches',
        searchText: 'tool switches integrations connectors toggle enable disable',
        run: () => {
          setSessionTab('mc-integrations-tab', 'tools')
          onNavigate('integrations')
          window.dispatchEvent(new Event('mc-open-tool-switches'))
        }
      }
    ]

    const pages: OmniItem[] = views.map(view => ({
      id: `page:${view.id}`,
      group: 'Pages',
      label: view.label,
      hint: view.group ?? 'Page',
      searchText: `${view.label} ${view.id} ${view.group ?? ''} ${PAGE_KEYWORDS[view.id] ?? ''}`,
      run: () => onNavigate(view.id)
    }))

    const tabs: OmniItem[] = [
      ...PIPELINE_TABS.map(tab => ({
        id: `tab:pipeline:${tab.id}`,
        group: 'Pages' as const,
        label: tab.label,
        hint: 'Pipeline',
        searchText: `${tab.label} ${tab.words}`,
        run: () => onNavigate('pipeline', { pipelineTab: tab.id })
      })),
      ...EVENT_TABS.map(tab => ({
        id: `tab:${tab.view}:${tab.id}`,
        group: 'Pages' as const,
        label: tab.label,
        hint: tab.view === 'agents' ? 'Agents' : 'Conversations',
        searchText: `${tab.label} ${tab.words}`,
        run: () => {
          setSessionTab(tab.view === 'agents' ? 'mc-agents-tab' : 'mc-conv-tab', tab.id)
          onNavigate(tab.view)
          window.dispatchEvent(
            new CustomEvent(tab.view === 'agents' ? 'mc-open-agents-tab' : 'mc-open-conv-tab', { detail: tab.id })
          )
        }
      })),
      ...DASHBOARDS.filter(dashboard => dashboard.id !== 'mission-control').map(dashboard => ({
        id: `dashboard:${dashboard.id}`,
        group: 'Pages' as const,
        label: dashboard.name,
        hint: 'Dashboard',
        searchText: `${dashboard.name} ${dashboard.detail} dashboard switch`,
        run: () => {
          if (dashboard.remember) rememberDashboard(dashboard.remember)
          window.location.assign(dashboard.href)
        }
      }))
    ]

    const missionItems: OmniItem[] = missions.map(mission => ({
      id: `mission:${mission.id}`,
      group: 'Live Missions',
      label: mission.title,
      hint: mission.status.replaceAll('_', ' '),
      searchText: `${mission.title} ${mission.objective} ${mission.template} ${mission.assignments.map(a => `${a.title} ${a.department}`).join(' ')}`,
      run: () => onOpenWorkflow(mission.id)
    }))

    const leadItems: OmniItem[] = leads.map(lead => ({
      id: `lead:${lead.id}`,
      group: 'Pipeline Leads',
      label: lead.name,
      hint: lead.company || lead.status,
      searchText: `${lead.name} ${lead.company ?? ''} ${lead.email ?? ''} ${lead.status}`,
      run: () => onNavigate('pipeline', { pipelineTab: 'leads' })
    }))

    const agentItems: OmniItem[] = roster.map(entry => ({
      id: `agent:${entry.id}`,
      group: 'Agents',
      label: entry.displayName,
      hint: entry.department,
      searchText: `${entry.displayName} ${entry.department} ${entry.hermesProfile}`,
      run: () => onNavigate('agents')
    }))

    const toolItems: OmniItem[] = TOOL_REGISTRY.map(tool => ({
      id: `tool:${tool.id}`,
      group: 'Tools',
      label: tool.label,
      hint: `${tool.category} · ${tool.services.join(', ')}`,
      searchText: `${tool.label} ${tool.category} ${tool.what} ${tool.services.join(' ')}`,
      run: () => onNavigate('integrations')
    }))

    return [...actions, ...pages, ...tabs, ...missionItems, ...leadItems, ...agentItems, ...toolItems]
  }, [views, missions, leads, roster, onNavigate, onOpenWorkflow, onOpenNewMission])

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()

    if (!q) {
      return [
        ...allItems.filter(item => item.group === 'Quick Actions'),
        ...allItems.filter(item => item.id.startsWith('page:')),
        ...allItems.filter(item => item.group === 'Live Missions').slice(0, 4),
        ...allItems.filter(item => item.group === 'Agents').slice(0, 3)
      ]
    }

    const starts: OmniItem[] = []
    const contains: OmniItem[] = []

    for (const item of allItems) {
      const lowerLabel = item.label.toLowerCase()

      if (lowerLabel.startsWith(q)) starts.push(item)
      else if (lowerLabel.includes(q) || item.searchText.toLowerCase().includes(q)) contains.push(item)
    }

    return [...starts, ...contains].slice(0, 20)
  }, [allItems, query])

  const grouped = useMemo(() => {
    const byGroup = new Map<OmniGroup, OmniItem[]>()

    for (const item of matches) {
      const bucket = byGroup.get(item.group) ?? []

      bucket.push(item)
      byGroup.set(item.group, bucket)
    }

    return GROUP_ORDER.filter(group => byGroup.has(group)).map(group => ({
      group,
      items: byGroup.get(group)!
    }))
  }, [matches])

  const flatItems = useMemo(() => grouped.flatMap(section => section.items), [grouped])
  const safeActive = flatItems.length ? Math.min(active, flatItems.length - 1) : 0

  useEffect(() => {
    if (!open || !listRef.current) return
    const activeBtn = listRef.current.querySelector<HTMLElement>('[data-palette-active="true"]')

    activeBtn?.scrollIntoView({ block: 'nearest' })
  }, [safeActive, open])

  const execute = (item: OmniItem) => {
    onOpenChange(false)
    item.run()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onOpenChange(false)
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive(i => (flatItems.length ? Math.min(Math.min(i, flatItems.length - 1) + 1, flatItems.length - 1) : 0))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive(i => Math.max(Math.min(i, Math.max(flatItems.length - 1, 0)) - 1, 0))
    } else if (event.key === 'Enter' && flatItems[safeActive]) {
      event.preventDefault()
      execute(flatItems[safeActive])
    }
  }

  let runningIndex = 0

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className='mc-palette-backdrop'
          role='presentation'
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onClick={event => event.target === event.currentTarget && onOpenChange(false)}
        >
          <motion.div
            className='mc-palette'
            role='dialog'
            aria-modal='true'
            aria-label='Search Mission Control'
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 460, damping: 34 }}
          >
            <div className='mc-palette-head'>
              <Search size={16} aria-hidden='true' />
              <input
                autoFocus
                value={query}
                onChange={event => {
                  setQuery(event.target.value)
                  setActive(0)
                }}
                onKeyDown={onKeyDown}
                placeholder='Search pages, missions, leads, agents, tools, or actions…'
                aria-label='Search pages, missions, leads, agents, tools, or actions'
              />
              {query && (
                <button
                  type='button'
                  className='mc-palette-clear'
                  aria-label='Clear search'
                  onClick={() => {
                    setQuery('')
                    setActive(0)
                  }}
                >
                  <X size={14} aria-hidden='true' />
                </button>
              )}
              <kbd className='mc-v2-kbd'>Esc</kbd>
            </div>

            <ul ref={listRef} className='mc-palette-list' role='listbox'>
              {grouped.map(({ group, items }) => (
                <li key={group} role='presentation'>
                  <span className='mc-palette-group'>{group}</span>
                  <ul role='presentation'>
                    {items.map(item => {
                      const idx = runningIndex++
                      const isActive = idx === safeActive

                      return (
                        <li key={item.id} role='option' aria-selected={isActive}>
                          <button
                            type='button'
                            data-palette-active={isActive ? 'true' : undefined}
                            className={`mc-palette-item${isActive ? ' is-active' : ''}`}
                            onMouseEnter={() => setActive(idx)}
                            onClick={() => execute(item)}
                          >
                            <span className='mc-palette-item-lead'>
                              {item.id === 'action:ask-hermes' ? (
                                <MessageSquare size={14} aria-hidden='true' />
                              ) : item.id === 'action:approvals' ? (
                                <CheckSquare size={14} aria-hidden='true' />
                              ) : item.id === 'action:governance' ? (
                                <Shield size={14} aria-hidden='true' />
                              ) : item.id === 'action:runs' ? (
                                <Activity size={14} aria-hidden='true' />
                              ) : item.id === 'action:spend' ? (
                                <CreditCard size={14} aria-hidden='true' />
                              ) : item.id === 'action:tool-switches' ? (
                                <SlidersHorizontal size={14} aria-hidden='true' />
                              ) : (
                                <GroupIcon group={item.group} />
                              )}
                              <span>{item.label}</span>
                            </span>
                            <small>{item.hint}</small>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </li>
              ))}
              {flatItems.length === 0 && (
                <li className='mc-palette-empty'>
                  <small>No matching pages, missions, leads, agents, or tools.</small>
                </li>
              )}
            </ul>

            <div className='mc-palette-foot'>
              <span>
                <kbd className='mc-v2-kbd'>↑</kbd> <kbd className='mc-v2-kbd'>↓</kbd> navigate
              </span>
              <span>
                <kbd className='mc-v2-kbd'>↵</kbd> open
              </span>
              <span>
                <kbd className='mc-v2-kbd'>Esc</kbd> close
              </span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
