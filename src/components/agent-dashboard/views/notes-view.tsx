'use client'

import { useMemo, useState } from 'react'

import { ArrowRight, CalendarCheck, Check, Megaphone, MessageCircle, PenLine, Receipt, Star, TriangleAlert } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import { STAGE1_RUNS } from '../data'
import { useDashboard } from '../store'
import type { NotificationItem, ToneKey } from '../types'
import { BadgePill, EmptyNotice, PageHeader, PillTabs } from '../ui'

type NoteFilter = 'all' | 'you' | 'check' | 'news'

const KIND_BADGE: Record<NotificationItem['kind'], { label: string; tone: ToneKey }> = {
  you: { label: 'Needs you', tone: 'w' },
  check: { label: 'Caught', tone: 'k' },
  news: { label: 'News', tone: 'g' }
}

function NoteIcon({ item }: { item: NotificationItem }) {
  if (item.kind === 'check') return <TriangleAlert aria-hidden="true" />
  if (item.kind === 'news') return <Star aria-hidden="true" />
  if (item.deptSlug === 'operations') return <CalendarCheck aria-hidden="true" />
  if (item.deptSlug === 'finance') return <Receipt aria-hidden="true" />
  if (item.deptSlug === 'marketing') return <Megaphone aria-hidden="true" />
  if (item.deptSlug === 'customer-care') return <MessageCircle aria-hidden="true" />

  return <PenLine aria-hidden="true" />
}

export function NotesView() {
  const {
    notifications,
    approvedIds,
    readNoteIds,
    approveTask,
    markNoteRead,
    markAllNotesRead,
    openTaskCanvas,
    showToast
  } = useDashboard()

  const [filter, setFilter] = useState<NoteFilter>('all')
  const reduced = useReducedMotion()

  const isUnread = (note: NotificationItem) => {
    if (note.kind === 'you' && note.approvalId) {
      return !approvedIds.has(note.approvalId)
    }

    return !readNoteIds.has(note.id)
  }

  const [selectedId, setSelectedId] = useState<string>(
    () => notifications.find(isUnread)?.id ?? notifications[0]?.id ?? ''
  )

  const filtered = useMemo(() => {
    if (filter === 'all') return notifications

    return notifications.filter(note => note.kind === filter)
  }, [filter, notifications])

  const selected = useMemo(() => {
    return (
      filtered.find(note => note.id === selectedId) ??
      notifications.find(note => note.id === selectedId) ??
      filtered[0] ??
      notifications[0]
    )
  }, [filtered, notifications, selectedId])

  const deptNameFor = (slug: string) =>
    STAGE1_RUNS.find(run => run.slug === slug)?.department ?? slug

  const options = [
    { id: 'all' as const, label: `All ${notifications.length}` },
    { id: 'you' as const, label: 'Needs you' },
    { id: 'check' as const, label: 'Caught' },
    { id: 'news' as const, label: 'News' }
  ]

  const handleSelect = (note: NotificationItem) => {
    setSelectedId(note.id)

    if (note.kind !== 'you') {
      markNoteRead(note.id)
    }
  }

  const handleApprove = (note: NotificationItem) => {
    if (!note.approvalId) return
    approveTask(note.approvalId)
    showToast('Approved.')

    const nextWaiting = notifications.find(
      item => item.kind === 'you' && item.approvalId && item.approvalId !== note.approvalId && !approvedIds.has(item.approvalId)
    )

    if (nextWaiting) {
      setSelectedId(nextWaiting.id)
    }
  }

  const selectedApproved = selected?.approvalId ? approvedIds.has(selected.approvalId) : false

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="Notifications"
        description="What needs your yes, and what the checks caught along the way."
        actions={
          <div className="bfs-hd">
            <span className="bfs-tag">Sample data</span>
            <button type="button" className="bfs-btn" onClick={markAllNotesRead}>
              <Check aria-hidden="true" />
              Mark as read
            </button>
          </div>
        }
      />

      <div className="bfs-tools">
        <PillTabs
          options={options}
          value={filter}
          onChange={setFilter}
          layoutId="bfs-notes-filter"
          ariaLabel="Filter notifications"
        />
      </div>

      <div className="bfs-side2">
        <section className="bfs-card space-y-1">
          {filtered.length === 0 ? (
            <EmptyNotice text="No notifications in this group." />
          ) : (
            filtered.map((note, idx) => {
              const unread = isUnread(note)
              const active = selected?.id === note.id
              const badge = KIND_BADGE[note.kind]

              return (
                <motion.button
                  key={note.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleSelect(note)}
                  initial={reduced ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.28, delay: reduced ? 0 : idx * 0.03 }}
                  className="bfs-row bfs-nt"
                >
                  <span className="bfs-ic bfs-ic-soft">
                    <NoteIcon item={note} />
                  </span>
                  <span className="bfs-mid">
                    <b>{note.title}</b>
                    <span>{note.summary}</span>
                  </span>
                  <span className="bfs-end">
                    <small>{note.time}</small>
                    {unread ? (
                      <BadgePill tone={badge.tone}>{badge.label}</BadgePill>
                    ) : (
                      <BadgePill tone="n">{note.kind === 'you' ? 'Approved' : 'Read'}</BadgePill>
                    )}
                  </span>
                </motion.button>
              )
            })
          )}
        </section>

        {selected && (
          <section className="bfs-card bfs-nd">
            <h2>{selected.title}</h2>
            <p className="mt-1.5 text-[0.94rem] text-[var(--bfs-text)]">{selected.summary}</p>
            <dl>
              <dt>Department</dt>
              <dd>{deptNameFor(selected.deptSlug)}</dd>
              <dt>When</dt>
              <dd>{selected.time}</dd>
              <dt>Status</dt>
              <dd>
                {selected.kind === 'you'
                  ? selectedApproved
                    ? 'Approved'
                    : 'Waiting for you'
                  : 'Handled'}
              </dd>
            </dl>
            <div className="bfs-hd">
              {selected.kind === 'you' && !selectedApproved && selected.approvalId && (
                <button
                  type="button"
                  className="bfs-btn"
                  onClick={() => handleApprove(selected)}
                >
                  <Check aria-hidden="true" />
                  Approve
                </button>
              )}
              <button
                type="button"
                className="bfs-sm"
                onClick={() =>
                  openTaskCanvas(
                    selected.canvasId,
                    selected.kind === 'you' && !selectedApproved ? 'waiting' : 'play'
                  )
                }
              >
                See the work
                <ArrowRight aria-hidden="true" />
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
