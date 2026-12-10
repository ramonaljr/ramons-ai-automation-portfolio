'use client'

import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'

import { matchPalette, paletteItems, type PaletteItem } from '@/lib/mission-control/tool-registry'
import type { View } from '@/lib/mission-control/views'

import { openConsole } from './console-intent'

import './tools-runs.css'

/** Cmd+K (or Ctrl+K) palette that jumps to any page, tool, engine or action. */
export function CommandPalette({
  views,
  onNavigate
}: {
  views: { id: View; label: string }[]
  onNavigate: (view: View) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const items = useMemo(() => paletteItems(views), [views])
  const matches = useMemo(() => matchPalette(items, query), [items, query])

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen(value => !value)
        setQuery('')
        setActive(0)
      }
    }

    window.addEventListener('keydown', onKey)

    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!open) return null

  const run = (item: PaletteItem) => {
    setOpen(false)
    const target = item.target

    if (target.kind === 'view') return onNavigate(target.view as View)

    if (target.kind === 'tool') {
      onNavigate('console')

      return openConsole({ tab: 'tools', tool: target.tool })
    }

    if (target.name === 'mc-open-hub') {
      onNavigate('console')

      return openConsole({ tab: 'hub' })
    }

    if (target.name === 'mc-open-runs') {
      onNavigate('console')

      return openConsole({ tab: 'runs' })
    }

    onNavigate('tasks')
    window.setTimeout(() => window.dispatchEvent(new Event(target.name)), 50)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') setOpen(false)

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive(i => Math.min(i + 1, matches.length - 1))
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive(i => Math.max(i - 1, 0))
    }

    if (event.key === 'Enter' && matches[active]) {
      event.preventDefault()
      run(matches[active])
    }
  }

  return (
    <div
      className='mc-palette-backdrop'
      role='presentation'
      onClick={e => e.target === e.currentTarget && setOpen(false)}
    >
      <div className='mc-palette' role='dialog' aria-modal='true' aria-label='Jump to'>
        <input
          autoFocus
          value={query}
          onChange={e => {
            setQuery(e.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
          placeholder='Jump to a page, tool or action'
          aria-label='Jump to a page, tool or action'
        />
        <ul role='listbox'>
          {matches.map((item, index) => (
            <li key={item.id} role='option' aria-selected={index === active}>
              <button
                type='button'
                className={index === active ? 'is-active' : undefined}
                onMouseEnter={() => setActive(index)}
                onClick={() => run(item)}
              >
                <span>{item.label}</span>
                <small>{item.hint}</small>
              </button>
            </li>
          ))}
          {matches.length === 0 && (
            <li>
              <small>Nothing matches.</small>
            </li>
          )}
        </ul>
      </div>
    </div>
  )
}
