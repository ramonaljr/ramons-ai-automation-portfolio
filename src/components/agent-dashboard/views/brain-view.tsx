'use client'

import { useMemo, useState, type CSSProperties } from 'react'

import {
  ArrowRight,
  Brain,
  Check,
  Lock,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'

import { useDataset } from '../dataset-context'
import { useDashboard } from '../store'
import type { AskTeamPreset } from '../types'
import { BadgePill, EmptyNotice, KpiCard, PageHeader, PillTabs } from '../ui'

type BrainTab = 'memory' | 'ask'

export function BrainView() {
  const dataset = useDataset()

  const {
    ownerRules,
    learnedMemories,
    proposedMemories,
    addOwnerRule,
    removeOwnerRule,
    addLearnedMemory,
    removeLearnedMemory,
    approveProposedMemory,
    rejectProposedMemory,
    openTaskCanvas
  } = useDashboard()

  const [tab, setTab] = useState<BrainTab>('memory')

  const [ruleTitle, setRuleTitle] = useState('')
  const [ruleBody, setRuleBody] = useState('')
  const [ruleCategory, setRuleCategory] = useState('Policy')

  const [memoryText, setMemoryText] = useState('')
  const [memoryScope, setMemoryScope] = useState('Workspace')

  const [question, setQuestion] = useState('')

  const [activeAnswer, setActiveAnswer] = useState<AskTeamPreset | null>(
    () => dataset.brain.askPresets[0] ?? null
  )

  const handleAddRule = (event: React.FormEvent) => {
    event.preventDefault()
    if (!ruleTitle.trim() || !ruleBody.trim()) return
    addOwnerRule(ruleTitle, ruleBody, ruleCategory)
    setRuleTitle('')
    setRuleBody('')
  }

  const handleAddMemory = (event: React.FormEvent) => {
    event.preventDefault()
    if (!memoryText.trim()) return
    addLearnedMemory(memoryText, memoryScope)
    setMemoryText('')
  }

  const matchAnswer = useMemo(() => {
    return (rawQuery: string): AskTeamPreset => {
      const q = rawQuery.trim().toLowerCase()

      const presetHit = dataset.brain.askPresets.find(preset => {
        const words = preset.question.toLowerCase().split(/\s+/).filter(w => w.length > 3)

        return words.some(w => q.includes(w))
      })

      if (presetHit) return presetHit

      const matchingRule = ownerRules.find(
        item => item.title.toLowerCase().includes(q) || item.rule.toLowerCase().includes(q)
      )

      const matchingMemory = learnedMemories.find(item => item.text.toLowerCase().includes(q))
      const matchingClient = dataset.brain.clientIndex.find(item => item.name.toLowerCase().includes(q))

      const cited: string[] = []
      const snippets: string[] = []

      if (matchingRule) {
        cited.push(`Owner Rule: ${matchingRule.title}`)
        snippets.push(`Rule "${matchingRule.title}": ${matchingRule.rule}`)
      }

      if (matchingMemory) {
        cited.push(`Learned Memory: ${matchingMemory.scope}`)
        snippets.push(`Remembered fact: ${matchingMemory.text}`)
      }

      if (matchingClient) {
        cited.push(`Client Index: ${matchingClient.name}`)
        snippets.push(`${matchingClient.name} (${matchingClient.tag}): ${matchingClient.summary}`)
      }

      if (snippets.length === 0) {
        return {
          id: `ask-fallback-${Date.now()}`,
          question: rawQuery.trim(),
          answeredBy: 'Brain 5-Layer Index (Sample Sandbox)',
          answer: `Checked ${ownerRules.length} owner rules, ${dataset.brain.clientIndex.length} indexed records, and ${learnedMemories.length} learned memories. No exact match was found for "${rawQuery.trim()}" in this offline sample sandbox. Try one of the grounded presets above.`,
          citedLayers: [`Owner Rules (${ownerRules.length})`, `Client Index (${dataset.brain.clientIndex.length})`, `Learned Memories (${learnedMemories.length})`],
          ruleChecks: ['Zero invented figures', 'Offline sample sandbox']
        }
      }

      return {
        id: `ask-live-${Date.now()}`,
        question: rawQuery.trim(),
        answeredBy: 'Brain 5-Layer Memory',
        answer: snippets.join(' '),
        citedLayers: cited,
        ruleChecks: ['Grounded in active Brain layers', 'Zero invented figures']
      }
    }
  }, [dataset.brain.askPresets, dataset.brain.clientIndex, learnedMemories, ownerRules])

  const handleAskSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!question.trim()) return
    setActiveAnswer(matchAnswer(question))
    setQuestion('')
  }

  return (
    <div className="bfs-view">
      <PageHeader
        title="Brain & Memory"
        description={dataset.brain.summary}
        actions={
          <div className="bfs-hd">
            <span className="bfs-tag">Sample data</span>
            <PillTabs
              options={[
                { id: 'memory' as const, label: `5-Layer Memory` },
                { id: 'ask' as const, label: 'Ask AI Team' }
              ]}
              value={tab}
              onChange={setTab}
              layoutId={`bfs-brain-tab-${dataset.id}`}
              ariaLabel="Brain sections"
            />
          </div>
        }
      />

      {tab === 'memory' ? (
        <div className="space-y-5">
          <div className="bfs-kpis bfs-kpis-4">
            <KpiCard title="Layer 1 · Owner rules" value={ownerRules.length} detail="Read before every run" />
            <KpiCard title="Layer 2 · Account index" value={dataset.brain.clientIndex.length} detail="Active profiles" />
            <KpiCard title="Layer 4 · Learned" value={learnedMemories.length} detail="Approved durable facts" />
            <KpiCard
              title="Layer 5 · Proposed"
              value={proposedMemories.length}
              detail={proposedMemories.length > 0 ? 'Waiting your approval' : 'All reviewed'}
            />
          </div>

          <section className="bfs-card space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  Layer 5 · Proposed Memories (Approval Gate)
                </h2>
                <p className="text-[0.86rem] text-[var(--bfs-text)]">
                  Facts agents noticed during runs. Nothing enters the Brain until you approve it.
                </p>
              </div>
              <BadgePill tone={proposedMemories.length > 0 ? 'w' : 'g'}>
                {proposedMemories.length > 0 ? `${proposedMemories.length} waiting` : 'Up to date'}
              </BadgePill>
            </div>

            {proposedMemories.length === 0 ? (
              <EmptyNotice text="All proposed memories have been reviewed." />
            ) : (
              <div className="space-y-3">
                {proposedMemories.map(item => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[var(--bfs-hair)] bg-[var(--bfs-surface)] p-4"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-[0.92rem] font-medium text-[var(--bfs-ink)]">{item.text}</p>
                      <p className="text-[0.8rem] text-[var(--bfs-text)]">
                        <b>{item.sourceRole}</b> · {item.scope} · {item.proposedAt}
                      </p>
                      <p className="text-[0.8rem] text-[var(--bfs-text-muted)]">Reason: {item.reason}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        className="bfs-btn bfs-btn-p"
                        onClick={() => approveProposedMemory(item.id)}
                      >
                        <Check aria-hidden="true" />
                        Approve &amp; promote
                      </button>
                      <button
                        type="button"
                        className="bfs-sm"
                        onClick={() => rejectProposedMemory(item.id)}
                      >
                        <X aria-hidden="true" />
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <div className="bfs-two">
            <section className="bfs-card space-y-4">
              <div>
                <h2>Layer 1 · Owner Rules</h2>
                <p className="text-[0.84rem] text-[var(--bfs-text)]">
                  Permanent rules read at the top of every agent prompt.
                </p>
              </div>
              <div className="space-y-2.5">
                {ownerRules.map(item => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-[var(--bfs-hair)] bg-[var(--bfs-surface)] p-3.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <b className="text-[0.9rem] text-[var(--bfs-ink)]">{item.title}</b>
                        <BadgePill tone={item.locked ? 'w' : 'n'}>
                          {item.locked ? (
                            <span className="inline-flex items-center gap-1">
                              <Lock className="h-3 w-3" aria-hidden="true" />
                              Locked
                            </span>
                          ) : (
                            item.category
                          )}
                        </BadgePill>
                      </div>
                      <p className="text-[0.83rem] text-[var(--bfs-text)]">{item.rule}</p>
                    </div>
                    {!item.locked && (
                      <button
                        type="button"
                        className="bfs-sm shrink-0"
                        aria-label={`Remove rule ${item.title}`}
                        onClick={() => removeOwnerRule(item.id)}
                      >
                        <Trash2 aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <form onSubmit={handleAddRule} className="space-y-2 border-t border-[var(--bfs-hair)] pt-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    className="rounded-lg border border-[var(--bfs-hair)] bg-white px-3 py-2 text-[0.85rem] text-[var(--bfs-ink)]"
                    placeholder="Rule title"
                    value={ruleTitle}
                    onChange={event => setRuleTitle(event.target.value)}
                  />
                  <input
                    className="rounded-lg border border-[var(--bfs-hair)] bg-white px-3 py-2 text-[0.85rem] text-[var(--bfs-ink)]"
                    placeholder="Category (e.g. Policy)"
                    value={ruleCategory}
                    onChange={event => setRuleCategory(event.target.value)}
                  />
                </div>
                <div className="flex gap-2">
                  <input
                    className="min-w-0 flex-1 rounded-lg border border-[var(--bfs-hair)] bg-white px-3 py-2 text-[0.85rem] text-[var(--bfs-ink)]"
                    placeholder="Add a permanent rule agents must always follow..."
                    value={ruleBody}
                    onChange={event => setRuleBody(event.target.value)}
                  />
                  <button type="submit" className="bfs-btn shrink-0">
                    <Plus aria-hidden="true" />
                    Add rule
                  </button>
                </div>
              </form>
            </section>

            <section className="bfs-card space-y-4">
              <div>
                <h2>Layer 4 · Learned Memories</h2>
                <p className="text-[0.84rem] text-[var(--bfs-text)]">
                  Approved durable facts remembered across every run.
                </p>
              </div>
              <div className="space-y-2.5">
                {learnedMemories.map(item => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-[var(--bfs-hair)] bg-[var(--bfs-surface)] p-3.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-[0.87rem] text-[var(--bfs-ink)]">{item.text}</p>
                      <div className="flex flex-wrap items-center gap-2 text-[0.78rem] text-[var(--bfs-text-muted)]">
                        <BadgePill tone={item.confidence === 'Pinned' ? 'k' : 'g'}>{item.confidence}</BadgePill>
                        <span>{item.scope}</span>
                        <span>· {item.sourceRole}</span>
                        <span>· {item.savedAt}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="bfs-sm shrink-0"
                      onClick={() => removeLearnedMemory(item.id)}
                    >
                      Forget
                    </button>
                  </div>
                ))}
              </div>

              <form onSubmit={handleAddMemory} className="space-y-2 border-t border-[var(--bfs-hair)] pt-3">
                <div className="flex gap-2">
                  <input
                    className="min-w-0 flex-1 rounded-lg border border-[var(--bfs-hair)] bg-white px-3 py-2 text-[0.85rem] text-[var(--bfs-ink)]"
                    placeholder="Pin a durable fact into Brain memory..."
                    value={memoryText}
                    onChange={event => setMemoryText(event.target.value)}
                  />
                  <input
                    className="w-32 shrink-0 rounded-lg border border-[var(--bfs-hair)] bg-white px-3 py-2 text-[0.85rem] text-[var(--bfs-ink)]"
                    placeholder="Scope"
                    value={memoryScope}
                    onChange={event => setMemoryScope(event.target.value)}
                  />
                  <button type="submit" className="bfs-btn shrink-0">
                    <Plus aria-hidden="true" />
                    Pin
                  </button>
                </div>
              </form>
            </section>
          </div>

          <section className="bfs-card overflow-hidden">
            <div className="mb-3">
              <h2>Layer 2 · Account &amp; Profile Index</h2>
              <p className="text-[0.84rem] text-[var(--bfs-text)]">
                Compact profile index injected so roles know active accounts without guessing.
              </p>
            </div>
            <div className="bfs-tbl" style={{ '--c': '1.2fr .9fr 2fr 1.2fr .7fr' } as CSSProperties}>
              <div className="bfs-tr bfs-th">
                <span>Account</span>
                <span>Tag</span>
                <span>Active Context</span>
                <span>Preference</span>
                <span>Updated</span>
              </div>
              {dataset.brain.clientIndex.map(row => (
                <div key={row.id} className="bfs-tr">
                  <b className="text-[0.88rem] text-[var(--bfs-ink)]">{row.name}</b>
                  <BadgePill tone="n">{row.tag}</BadgePill>
                  <span className="bfs-x">{row.summary}</span>
                  <span className="bfs-x">{row.preference}</span>
                  <span className="bfs-x bfs-tn">{row.updatedAt}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="bfs-card overflow-hidden">
            <div className="mb-3">
              <h2>Layer 3 · Already Reported (Deduplication Log)</h2>
              <p className="text-[0.84rem] text-[var(--bfs-text)]">
                Prevents agents from repeating the same alert, email, or flag twice.
              </p>
            </div>
            <div className="bfs-tbl" style={{ '--c': '1.2fr 2fr 1fr .8fr .6fr' } as CSSProperties}>
              <div className="bfs-tr bfs-th">
                <span>Event Key</span>
                <span>Summary</span>
                <span>Reported By</span>
                <span>When</span>
                <span>Status</span>
              </div>
              {dataset.brain.alreadyReported.map(row => (
                <div key={row.id} className="bfs-tr">
                  <code className="text-[0.78rem] text-[var(--bfs-ink)]">{row.eventKey}</code>
                  <span className="bfs-x">{row.summary}</span>
                  <span className="bfs-x">{row.reportedBy}</span>
                  <span className="bfs-x bfs-tn">{row.reportedAt}</span>
                  <BadgePill tone={row.status === 'Held' ? 'w' : row.status === 'Sent' ? 'g' : 'n'}>
                    {row.status}
                  </BadgePill>
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : (
        <div className="space-y-5">
          <section className="bfs-card space-y-4">
            <div>
              <h2 className="flex items-center gap-2">
                <Brain className="h-4 w-4" aria-hidden="true" />
                Ask Your AI Team (Grounded Sandbox)
              </h2>
              <p className="text-[0.86rem] text-[var(--bfs-text)]">
                Ask about rules, exceptions, or active accounts. Answers cite exact Brain memory layers and deterministic checks with zero external API calls.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {dataset.brain.askPresets.map(preset => (
                <button
                  key={preset.id}
                  type="button"
                  className="bfs-sm"
                  onClick={() => setActiveAnswer(preset)}
                >
                  {preset.question}
                </button>
              ))}
            </div>

            <form onSubmit={handleAskSubmit} className="flex gap-2">
              <input
                className="min-w-0 flex-1 rounded-xl border border-[var(--bfs-hair)] bg-white px-4 py-2.5 text-[0.9rem] text-[var(--bfs-ink)]"
                placeholder="Ask a question grounded in this workspace's Brain memory..."
                value={question}
                onChange={event => setQuestion(event.target.value)}
              />
              <button type="submit" className="bfs-btn bfs-btn-p shrink-0">
                <Send aria-hidden="true" />
                Ask team
              </button>
            </form>
          </section>

          {activeAnswer && (
            <section className="bfs-card space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-[0.8rem] font-medium uppercase tracking-wide text-[var(--bfs-text-muted)]">
                    Question
                  </p>
                  <h2 className="text-[1.08rem]">{activeAnswer.question}</h2>
                </div>
                <BadgePill tone="g">{activeAnswer.answeredBy}</BadgePill>
              </div>

              <p className="rounded-xl border border-[var(--bfs-hair)] bg-[var(--bfs-surface)] p-4 text-[0.94rem] leading-relaxed text-[var(--bfs-ink)]">
                {activeAnswer.answer}
              </p>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <small className="text-[0.76rem] font-semibold uppercase tracking-wide text-[var(--bfs-text-muted)]">
                    Cited Brain Memory Layers
                  </small>
                  <div className="flex flex-wrap gap-2">
                    {activeAnswer.citedLayers.map(layer => (
                      <BadgePill key={layer} tone="k">
                        {layer}
                      </BadgePill>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <small className="text-[0.76rem] font-semibold uppercase tracking-wide text-[var(--bfs-text-muted)]">
                    Deterministic Rule Checks
                  </small>
                  <div className="flex flex-wrap gap-2">
                    {activeAnswer.ruleChecks.map(check => (
                      <BadgePill key={check} tone="g">
                        <span className="inline-flex items-center gap-1">
                          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                          {check}
                        </span>
                      </BadgePill>
                    ))}
                  </div>
                </div>
              </div>

              {activeAnswer.relatedTaskId && (
                <div>
                  <button
                    type="button"
                    className="bfs-btn"
                    onClick={() => openTaskCanvas(activeAnswer.relatedTaskId!, 'play')}
                  >
                    Inspect workflow canvas
                    <ArrowRight aria-hidden="true" />
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  )
}
