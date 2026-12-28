'use client'

import { useMemo, useState, type FormEvent } from 'react'

import { ChevronDown, ChevronUp, Pencil, Plus, Trash2 } from 'lucide-react'

import type { MemoryLayers, OwnerRule, OwnerRuleCommand } from '@/lib/mission-control/always-on-types'

import { requestAlwaysOn, useAlwaysOnResource } from './always-on-api'
import { moveTarget, RULE_MAX_CHARS, sortRules } from './always-on-format'
import { McConfirmDialog } from './tokari-ui'

import './always-on.css'

/**
 * Your rules: the first memory layer Hermes reads on every run, in this order. Only you edit them; Hermes
 * never changes a rule.
 */
export function OwnerRulesEditor() {
  const { status, data, error, replace } = useAlwaysOnResource<MemoryLayers>('/api/mission-control/memory-layers', '')
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<{ id: string; content: string } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<OwnerRule | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState('')

  const rules = useMemo(() => sortRules(data?.rules ?? []), [data])

  async function apply(command: OwnerRuleCommand, key: string): Promise<boolean> {
    if (busy) return false
    setBusy(key)
    setProblem('')

    try {
      replace(await requestAlwaysOn<MemoryLayers>('/api/mission-control/memory-layers', command))

      return true
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : 'The rule could not be saved.')

      return false
    } finally {
      setBusy(null)
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault()
    const content = draft.trim()

    if (!content) return
    if (await apply({ action: 'add', content }, 'add')) setDraft('')
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault()
    if (!editing) return
    const content = editing.content.trim()

    if (!content) return
    if (await apply({ action: 'update', id: editing.id, content }, editing.id)) setEditing(null)
  }

  function remove(rule: OwnerRule) {
    setDeleteTarget(rule)
  }

  async function confirmRemove() {
    if (!deleteTarget) return
    const rule = deleteTarget

    if (await apply({ action: 'delete', id: rule.id }, rule.id)) setDeleteTarget(null)
  }

  async function move(rule: OwnerRule, direction: 'up' | 'down') {
    const position = moveTarget(rules, rule.id, direction)

    if (position !== null) await apply({ action: 'move', id: rule.id, position }, rule.id)
  }

  return (
    <div className='mc-ao-rules' aria-labelledby='mc-ao-rules-title' role='group'>
      <div>
        <h3 id='mc-ao-rules-title'>Your rules</h3>
        <p className='mc-ao-help'>
          Hermes reads these first on every run, top to bottom, before anything else it remembers. Keep each one short.
        </p>
      </div>

      {status === 'unavailable' ? (
        <p className='mc-ao-muted'>Not switched on yet.</p>
      ) : status === 'loading' ? (
        <p className='mc-ao-muted'>Loading rules…</p>
      ) : status === 'error' ? (
        <p className='mc-ao-muted'>{error}</p>
      ) : (
        <>
          {rules.length === 0 ? (
            <p className='mc-ao-muted'>No rules yet. Add one below, for example: never promise a delivery date.</p>
          ) : (
            <ol className='mc-ao-list'>
              {rules.map((rule, index) => (
                <li key={rule.id} className='mc-ao-row' data-muted={rule.enabled ? undefined : 'true'}>
                  {editing?.id === rule.id ? (
                    <form className='mc-ao-answer' onSubmit={event => void saveEdit(event)}>
                      <input
                        value={editing.content}
                        maxLength={RULE_MAX_CHARS}
                        onChange={event => setEditing({ id: rule.id, content: event.target.value })}
                        aria-label={`Edit rule ${index + 1}`}
                      />
                      <button
                        type='submit'
                        className='mc-btn-primary'
                        disabled={Boolean(busy) || !editing.content.trim()}
                      >
                        {busy === rule.id ? 'Saving…' : 'Save'}
                      </button>
                      <button type='button' className='mc-btn-ghost' onClick={() => setEditing(null)}>
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <div className='mc-ao-row-main'>
                      <div className='mc-ao-row-body'>
                        <span className='mc-ao-row-summary'>
                          {index + 1}. {rule.content}
                        </span>
                        {!rule.enabled && <span className='mc-ao-row-note'>Off: Hermes does not read this rule.</span>}
                      </div>
                      <div className='mc-ao-row-actions'>
                        <button
                          type='button'
                          role='switch'
                          aria-checked={rule.enabled}
                          aria-label={`Rule ${index + 1} ${rule.enabled ? 'on' : 'off'}`}
                          className='mc-ao-switch'
                          disabled={Boolean(busy)}
                          onClick={() => void apply({ action: 'update', id: rule.id, enabled: !rule.enabled }, rule.id)}
                        >
                          <span />
                        </button>
                        <button
                          type='button'
                          className='mc-ao-icon-btn'
                          aria-label={`Move rule ${index + 1} up`}
                          disabled={Boolean(busy) || index === 0}
                          onClick={() => void move(rule, 'up')}
                        >
                          <ChevronUp size={14} aria-hidden='true' />
                        </button>
                        <button
                          type='button'
                          className='mc-ao-icon-btn'
                          aria-label={`Move rule ${index + 1} down`}
                          disabled={Boolean(busy) || index === rules.length - 1}
                          onClick={() => void move(rule, 'down')}
                        >
                          <ChevronDown size={14} aria-hidden='true' />
                        </button>
                        <button
                          type='button'
                          className='mc-ao-icon-btn'
                          aria-label={`Edit rule ${index + 1}`}
                          disabled={Boolean(busy)}
                          onClick={() => setEditing({ id: rule.id, content: rule.content })}
                        >
                          <Pencil size={14} aria-hidden='true' />
                        </button>
                        <button
                          type='button'
                          className='mc-ao-icon-btn'
                          aria-label={`Delete rule ${index + 1}`}
                          disabled={Boolean(busy)}
                          onClick={() => void remove(rule)}
                        >
                          <Trash2 size={14} aria-hidden='true' />
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}

          <form className='mc-ao-answer' onSubmit={event => void add(event)}>
            <input
              value={draft}
              maxLength={RULE_MAX_CHARS}
              onChange={event => setDraft(event.target.value)}
              placeholder='Add a rule, up to 500 characters'
              aria-label='New rule'
            />
            <button type='submit' className='mc-btn-primary' disabled={Boolean(busy) || !draft.trim()}>
              <Plus size={14} aria-hidden='true' /> {busy === 'add' ? 'Adding…' : 'Add rule'}
            </button>
          </form>
        </>
      )}

      {problem && (
        <p className='mc-ao-error' role='alert'>
          {problem}
        </p>
      )}

      <McConfirmDialog
        open={Boolean(deleteTarget)}
        title='Delete this rule?'
        description={
          deleteTarget ? `Hermes stops reading it at once.\n\n"${deleteTarget.content}"` : ''
        }
        confirmLabel='Delete rule'
        tone='danger'
        busy={Boolean(deleteTarget && busy === deleteTarget.id)}
        onConfirm={() => void confirmRemove()}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  )
}
