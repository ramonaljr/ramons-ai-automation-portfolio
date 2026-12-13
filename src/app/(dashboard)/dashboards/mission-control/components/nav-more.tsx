'use client'

import { useEffect, useRef, useState } from 'react'
import type { ComponentType } from 'react'

import { createPortal } from 'react-dom'

import { MoreHorizontal } from 'lucide-react'

import type { View } from '@/lib/mission-control/views'

type Item = { id: View; label: string; icon: ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' }> }

// The views you open less often live behind one "More" button, so the bar keeps its labels
// readable. When one of them is open, the button takes its name so you can still see where you are.
export function NavMore({ items, view, onSelect }: { items: Item[]; view: View; onSelect: (id: View) => void }) {
  const [place, setPlace] = useState<{ left: number; top?: number; bottom?: number } | null>(null)
  const [host, setHost] = useState<Element | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const current = items.find(item => item.id === view)
  const CurrentIcon = current?.icon ?? MoreHorizontal

  useEffect(() => {
    if (!place) return

    function close(event: Event) {
      const target = event.target as Node

      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return
      setPlace(null)
    }

    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setPlace(null)
      buttonRef.current?.focus()
    }

    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', close)

    menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus()

    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', close)
    }
  }, [place])

  function toggle() {
    if (place) {
      setPlace(null)

      return
    }

    const rect = buttonRef.current?.getBoundingClientRect()

    if (!rect) return

    // The nav sits at the top on desktop and at the bottom on phones: open toward the free space.
    const left = Math.min(rect.left, window.innerWidth - 220)

    // The nav's backdrop blur would trap a fixed menu inside it, so the menu mounts on the shell,
    // which still carries the theme's colours.
    setHost(buttonRef.current?.closest('.mc-shell') ?? document.body)

    setPlace(
      rect.top > window.innerHeight / 2
        ? { left, bottom: window.innerHeight - rect.top + 8 }
        : { left, top: rect.bottom + 8 }
    )
  }

  return (
    <>
      <button
        ref={buttonRef}
        type='button'
        className='mc-nav-more'
        aria-haspopup='menu'
        aria-expanded={place !== null}
        aria-label={current ? `${current.label} (more views)` : 'More views'}
        title={current ? `${current.label} · more views` : 'More views'}
        aria-current={current ? 'page' : undefined}
        onClick={toggle}
      >
        <CurrentIcon size={17} aria-hidden='true' />
        <span className='mc-nav-label'>{current?.label ?? 'More'}</span>
        <span className='mc-nav-short'>{current ? current.label.split(' ')[0] : 'More'}</span>
      </button>

      {place &&
        host &&
        createPortal(
          <div ref={menuRef} className='mc-nav-menu' role='menu' aria-label='More views' style={place}>
          {items.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type='button'
              role='menuitemradio'
              aria-checked={view === id}
              onClick={() => {
                onSelect(id)
                setPlace(null)
              }}
            >
              <Icon size={16} aria-hidden='true' />
              {label}
            </button>
          ))}
          </div>,
          host
        )}
    </>
  )
}
