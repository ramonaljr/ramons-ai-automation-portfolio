'use client'

import { useMemo, useState } from 'react'

import { Copy, Lock, Plus, ShieldCheck } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import { useDataset } from '../dataset-context'
import { useDashboard } from '../store'
import { BadgePill, EmptyNotice, Modal, PageHeader, PillTabs, RunIcon, SearchField } from '../ui'

export function PromptsView() {
  const reducedMotion = Boolean(useReducedMotion())
  const dataset = useDataset()
  const { ownerRules, promptNotes, savePromptNote, showToast } = useDashboard()
  const ownerRulesHeading = dataset.copy.brain?.ownerRulesHeading ?? 'Owner Rules'

  const defaultIdx = dataset.copy.prompts.defaultSelectedIndex
  const [deptFilter, setDeptFilter] = useState<string>('all')
  const [query, setQuery] = useState<string>('')

  const [selectedId, setSelectedId] = useState<string>(
    dataset.prompts[defaultIdx]?.id ?? dataset.prompts[0]?.id ?? ''
  )

  const [draftOpen, setDraftOpen] = useState(false)
  const [draftRole, setDraftRole] = useState(dataset.copy.prompts.draftModalRole)
  const [draftDept, setDraftDept] = useState(dataset.copy.prompts.draftModalDept)
  const [draftText, setDraftText] = useState(dataset.copy.prompts.draftModalText)

  const tabs = useMemo(() => {
    return [
      { id: 'all', label: `All ${dataset.prompts.length}` },
      ...dataset.runs.map(run => ({
        id: run.slug,
        label: `${run.department} ${dataset.prompts.filter(prompt => prompt.deptSlug === run.slug).length}`
      }))
    ]
  }, [dataset.prompts, dataset.runs])

  const filteredPrompts = useMemo(() => {
    const q = query.trim().toLowerCase()

    return dataset.prompts.filter(prompt => {
      if (deptFilter !== 'all' && prompt.deptSlug !== deptFilter) return false
      if (!q) return true

      return `${prompt.roleName} ${prompt.instructions} ${prompt.inputs.join(' ')} ${prompt.guardrail}`
        .toLowerCase()
        .includes(q)
    })
  }, [dataset.prompts, deptFilter, query])

  const activePrompt = useMemo(() => {
    return (
      filteredPrompts.find(prompt => prompt.id === selectedId) ??
      filteredPrompts[0] ??
      dataset.prompts.find(prompt => prompt.id === selectedId) ??
      dataset.prompts[0]
    )
  }, [dataset.prompts, filteredPrompts, selectedId])

  const activeDeptName =
    dataset.runs.find(run => run.slug === activePrompt?.deptSlug)?.department ?? activePrompt?.deptSlug

  const handleCopy = async () => {
    if (!activePrompt) return

    const text = activePrompt.instructions

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
      } else {
        const helper = document.createElement('textarea')

        helper.value = text
        helper.setAttribute('readonly', '')
        helper.style.position = 'fixed'
        helper.style.opacity = '0'
        document.body.appendChild(helper)
        helper.select()
        document.execCommand('copy')
        document.body.removeChild(helper)
      }
    } catch {
      // Fallback silently in restricted contexts; still confirm action for sample UX.
    }

    showToast('Instructions copied.')
  }

  const enterProps = reducedMotion
    ? {}
    : {
        initial: { opacity: 0, y: 14 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.4, ease: [0.2, 0.8, 0.2, 1] as const }
      }

  return (
    <motion.div className="bfs-view" {...enterProps}>
      <PageHeader
        title="Prompt Library"
        description={dataset.copy.prompts.description}
        actions={
          <div className="bfs-hd">
            <span className="bfs-tag">Sample data</span>
            <button
              type="button"
              className="bfs-btn"
              onClick={() => setDraftOpen(true)}
            >
              <Plus aria-hidden="true" />
              New prompt
            </button>
          </div>
        }
      />

      <div className="bfs-tools">
        <PillTabs
          options={tabs}
          value={deptFilter}
          onChange={setDeptFilter}
          layoutId={`prompts-filter-pill-${dataset.id}`}
          ariaLabel="Filter prompts by department"
        />
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Search prompts"
          ariaLabel="Search prompts"
        />
      </div>

      <div className="bfs-side2">
        <div className="space-y-4 min-w-0">
          <section className="bfs-card space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-[1rem]">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Active Brain Layer 1 {ownerRulesHeading} (injected at top of prompt)
              </h2>
              <BadgePill tone="k">{ownerRules.length} active</BadgePill>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {ownerRules.map(rule => (
                <div
                  key={rule.id}
                  className="rounded-xl border border-[var(--bfs-hair)] bg-[var(--bfs-surface)] px-3 py-2 text-[0.8rem]"
                >
                  <b className="inline-flex items-center gap-1.5 text-[var(--bfs-ink)]">
                    {rule.locked && <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />}
                    {rule.title}
                  </b>
                  <p className="mt-0.5 text-[var(--bfs-text)]">{rule.rule}</p>
                </div>
              ))}
            </div>
          </section>

          <div className="bfs-cards bfs-two2">
            {filteredPrompts.length > 0 ? (
              filteredPrompts.map(prompt => {
                const active = activePrompt?.id === prompt.id
                const savedDraft = promptNotes[prompt.roleName]

                return (
                  <motion.button
                    key={prompt.id}
                    type="button"
                    layout={!reducedMotion}
                    className="bfs-card bfs-pr"
                    aria-pressed={active}
                    onClick={() => setSelectedId(prompt.id)}
                  >
                    <span className="bfs-ic">
                      <RunIcon name={prompt.icon} />
                    </span>
                    <b>{prompt.roleName}</b>
                    <span>{savedDraft ?? prompt.instructions}</span>
                    <span className="bfs-tags">
                      {savedDraft && <BadgePill tone="k">Session draft</BadgePill>}
                      {prompt.inputs.map(input => (
                        <BadgePill key={input} tone="n">
                          {input}
                        </BadgePill>
                      ))}
                    </span>
                  </motion.button>
                )
              })
            ) : (
              <EmptyNotice text="Nothing matches that search." />
            )}
          </div>
        </div>

        {activePrompt && (
          <motion.section
            key={activePrompt.id}
            initial={reducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
            className="bfs-card bfs-pv min-w-0"
          >
            <h2>{activePrompt.roleName}</h2>
            <p>{activeDeptName}</p>
            <h3>Instructions</h3>
            <blockquote>{promptNotes[activePrompt.roleName] ?? activePrompt.instructions}</blockquote>
            {promptNotes[activePrompt.roleName] && (
              <p className="mt-2 text-xs text-[var(--bfs-text)]">
                Showing your saved session draft note for this role.
              </p>
            )}
            <h3>What it is given</h3>
            <div>
              {activePrompt.inputs.map(input => (
                <div key={input} className="bfs-inp">
                  {input}
                </div>
              ))}
            </div>
            <h3>What it may never do</h3>
            <p>{activePrompt.guardrail}</p>
            <button type="button" className="bfs-sm" onClick={handleCopy}>
              <Copy aria-hidden="true" />
              Copy
            </button>
          </motion.section>
        )}
      </div>

      <Modal
        open={draftOpen}
        onClose={() => setDraftOpen(false)}
        title="Draft a prompt (sample preview)"
        description="Preview how new agent instructions are structured with clear limits and saved as a session draft note."
        footer={
          <>
            <button type="button" className="bfs-btn bfs-btn-ghost" onClick={() => setDraftOpen(false)}>
              Close
            </button>
            <button
              type="button"
              className="bfs-btn"
              onClick={() => {
                savePromptNote(draftRole, draftDept, draftText)
                setDraftOpen(false)
              }}
            >
              Save note
            </button>
          </>
        }
      >
        <div className="bfs-modal-form">
          <label className="bfs-fld">
            <span>Role name</span>
            <input
              type="text"
              value={draftRole}
              onChange={event => setDraftRole(event.target.value)}
            />
          </label>
          <label className="bfs-fld">
            <span>Department</span>
            <select value={draftDept} onChange={event => setDraftDept(event.target.value)}>
              {dataset.runs.map(run => (
                <option key={run.slug} value={run.slug}>
                  {run.department}
                </option>
              ))}
            </select>
          </label>
          <label className="bfs-fld">
            <span>Instructions</span>
            <textarea
              className="bfs-textarea"
              rows={3}
              value={draftText}
              onChange={event => setDraftText(event.target.value)}
            />
          </label>
          <div className="rounded-2xl border border-[var(--bfs-hair)] bg-[var(--bfs-bg)] p-3 text-xs text-[var(--bfs-text)]">
            <b className="text-[var(--bfs-ink)]">Required guardrail:</b> {dataset.copy.prompts.draftModalGuardrail}
          </div>
        </div>
      </Modal>
    </motion.div>
  )
}
