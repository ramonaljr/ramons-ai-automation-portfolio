'use client'

import { useMemo, useState } from 'react'

import { ArrowRight, Bot, Hand, Send } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import { useDataset } from '../dataset-context'
import { useDashboard } from '../store'
import { BadgePill, EmptyNotice, FaceAvatar, PageHeader, PillTabs, SearchField } from '../ui'

type ChatFilter = 'all' | 'w' | 'g'

export function ChatView() {
  const reducedMotion = Boolean(useReducedMotion())
  const dataset = useDataset()

  const {
    chatThreads,
    activeChatId,
    openChat,
    addChatNote,
    takeoverChatIds,
    toggleChatTakeover,
    isApproved,
    openTaskCanvas,
    showToast
  } = useDashboard()

  const [filter, setFilter] = useState<ChatFilter>('all')
  const [query, setQuery] = useState<string>('')
  const [noteDraft, setNoteDraft] = useState<string>('')

  const getStatus = (threadId: string) => {
    const thread = chatThreads.find(item => item.id === threadId)

    if (!thread) return { label: 'Handled', tone: 'g' as const, needsYou: false, ownerHandling: false }

    if (takeoverChatIds.has(thread.id)) {
      return { label: `${dataset.ownerLabel} handling`, tone: 'k' as const, needsYou: true, ownerHandling: true }
    }

    if (thread.linkedApprovalId && isApproved(thread.linkedApprovalId)) {
      return { label: 'Approved', tone: 'g' as const, needsYou: false, ownerHandling: false }
    }

    const needsYou = Boolean(thread.linkedApprovalId && !isApproved(thread.linkedApprovalId))

    return {
      label: thread.statusLabel,
      tone: needsYou ? ('w' as const) : thread.statusTone,
      needsYou,
      ownerHandling: false
    }
  }

  const filteredThreads = useMemo(() => {
    const q = query.trim().toLowerCase()

    return chatThreads.filter(thread => {
      const ownerHandling = takeoverChatIds.has(thread.id)
      const approved = Boolean(thread.linkedApprovalId && isApproved(thread.linkedApprovalId))
      const needsYou = ownerHandling || Boolean(thread.linkedApprovalId && !approved)

      if (filter === 'w' && !needsYou) return false
      if (filter === 'g' && needsYou) return false
      if (!q) return true

      const deptName = dataset.runs.find(run => run.slug === thread.deptSlug)?.department ?? thread.deptSlug

      return `${thread.customer} ${thread.preview} ${thread.handledBy} ${deptName}`.toLowerCase().includes(q)
    })
  }, [chatThreads, dataset.runs, filter, isApproved, query, takeoverChatIds])

  const selectedThread = useMemo(() => {
    return (
      chatThreads.find(thread => thread.id === activeChatId) ??
      filteredThreads[0] ??
      chatThreads[0]
    )
  }, [activeChatId, chatThreads, filteredThreads])

  const selectedStatus = selectedThread
    ? getStatus(selectedThread.id)
    : { label: 'Handled', tone: 'g' as const, needsYou: false, ownerHandling: false }

  const selectedDept = dataset.runs.find(run => run.slug === selectedThread?.deptSlug)

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (!selectedThread || !noteDraft.trim()) return
    addChatNote(selectedThread.id, noteDraft)
    setNoteDraft('')
    showToast('Note added to this sample conversation.')
  }

  const enterProps = reducedMotion
    ? {}
    : {
        initial: { opacity: 0, y: 14 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.4, ease: [0.2, 0.8, 0.2, 1] as const }
      }

  const needsYouCount = chatThreads.filter(thread => getStatus(thread.id).needsYou).length
  const handledCount = chatThreads.length - needsYouCount

  return (
    <motion.div className="bfs-view" {...enterProps}>
      <PageHeader
        title="Conversations"
        description={dataset.copy.chat.description}
      />

      <div className="bfs-tools">
        <PillTabs<ChatFilter>
          options={[
            { id: 'all', label: `All ${chatThreads.length}` },
            { id: 'w', label: `Needs you ${needsYouCount}` },
            { id: 'g', label: `Handled ${handledCount}` }
          ]}
          value={filter}
          onChange={setFilter}
          layoutId={`chat-filter-pill-${dataset.id}`}
          ariaLabel="Filter conversations"
        />
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Search conversations"
          ariaLabel="Search conversations"
        />
      </div>

      <div className="bfs-card bfs-conv">
        <div className="bfs-cl">
          {filteredThreads.length > 0 ? (
            filteredThreads.map(thread => {
              const status = getStatus(thread.id)
              const deptName = dataset.runs.find(run => run.slug === thread.deptSlug)?.department ?? thread.deptSlug
              const isSelected = selectedThread?.id === thread.id

              return (
                <button
                  key={thread.id}
                  type="button"
                  className="bfs-row"
                  aria-pressed={isSelected}
                  onClick={() => openChat(thread.id)}
                >
                  <FaceAvatar name={thread.customer} color={thread.avatarColor} />
                  <span className="bfs-mid">
                    <b>{thread.customer}</b>
                    <span>{thread.preview}</span>
                    <small>{deptName}</small>
                  </span>
                  <span className="bfs-end">
                    <small>{thread.time}</small>
                    <BadgePill tone={status.tone}>{status.label}</BadgePill>
                  </span>
                </button>
              )
            })
          ) : (
            <EmptyNotice text="No conversations match." />
          )}
        </div>

        {selectedThread ? (
          <>
            <div className="bfs-talk min-w-0">
              <header className="flex-wrap gap-3">
                <div>
                  <h2>{selectedThread.customer}</h2>
                  <p>{selectedStatus.ownerHandling ? `${dataset.ownerLabel} handling` : `With ${selectedThread.handledBy}`}</p>
                </div>
                <div className="flex items-center gap-2">
                  <BadgePill tone={selectedStatus.tone}>{selectedStatus.label}</BadgePill>
                  <button
                    type="button"
                    className="bfs-sm xl:hidden"
                    onClick={() =>
                      openTaskCanvas(
                        selectedThread.canvasId,
                        selectedStatus.needsYou ? 'waiting' : 'play'
                      )
                    }
                  >
                    See the work
                    <ArrowRight aria-hidden="true" />
                  </button>
                </div>
              </header>

              <div className="bfs-msgs">
                {selectedThread.messages.map((message, index) => (
                  <motion.div
                    key={`${selectedThread.id}-msg-${index}`}
                    initial={reducedMotion ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3, delay: reducedMotion ? 0 : index * 0.05 }}
                    className={`bfs-say ${message.fromCustomer ? '' : 'bfs-say-us'}`}
                  >
                    <small>{message.sender}</small>
                    <p>{message.text}</p>
                  </motion.div>
                ))}
              </div>

              <form className="bfs-send" onSubmit={handleSubmit}>
                <input
                  aria-label="Write a note to the agent"
                  placeholder="Write a note to the agent"
                  value={noteDraft}
                  onChange={event => setNoteDraft(event.target.value)}
                />
                <div>
                  <button
                    type="button"
                    className="bfs-sm"
                    onClick={() => toggleChatTakeover(selectedThread.id)}
                  >
                    {selectedStatus.ownerHandling ? (
                      <>
                        <Bot aria-hidden="true" />
                        Return to agent
                      </>
                    ) : (
                      <>
                        <Hand aria-hidden="true" />
                        Take over
                      </>
                    )}
                  </button>
                  <button type="submit" className="bfs-btn">
                    Send
                    <Send aria-hidden="true" />
                  </button>
                </div>
              </form>
            </div>

            <div className="bfs-info">
              <FaceAvatar name={selectedThread.customer} color={selectedThread.avatarColor} size={56} />
              <h2>{selectedThread.customer}</h2>
              <p>{dataset.copy.chat.sampleCustomerLabel}</p>
              <dl>
                <dt>Department</dt>
                <dd>{selectedDept?.department ?? selectedThread.deptSlug}</dd>
                <dt>Handled by</dt>
                <dd>{selectedStatus.ownerHandling ? dataset.copy.chat.ownerLabel : selectedThread.handledBy}</dd>
                <dt>Came in by</dt>
                <dd>{selectedThread.channel}</dd>
                <dt>Waiting for</dt>
                <dd>{selectedStatus.needsYou ? 'You' : 'Nobody'}</dd>
              </dl>
              <button
                type="button"
                className="bfs-sm"
                onClick={() =>
                  openTaskCanvas(
                    selectedThread.canvasId,
                    selectedStatus.needsYou ? 'waiting' : 'play'
                  )
                }
              >
                See the work
                <ArrowRight aria-hidden="true" />
              </button>
            </div>
          </>
        ) : (
          <div className="bfs-talk">
            <EmptyNotice text="Select a conversation to view details." />
          </div>
        )}
      </div>
    </motion.div>
  )
}
