'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

import { AlertTriangle, CheckCircle2, Info, Search, X, XCircle } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'

/** Validates that a URL is strictly https:// with no CSS-breaking characters or credentials. */
export function safeHttpsUrl(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return ''
  const trimmed = raw.trim()

  if (!/^https:\/\/[^\s"'()<>\\]+$/.test(trimmed)) return ''

  try {
    const parsed = new URL(trimmed)

    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return ''

    return trimmed
  } catch {
    return ''
  }
}

export type McToastTone = 'ok' | 'warn' | 'bad' | 'info'

type ToastItem = {
  id: string
  message: string
  tone: McToastTone
}

const TOAST_EVENT = 'mc-toast'

/** Dispatches a toast notification rendered by `<McToastHost />`. */
export function emitMcToast(message: string, tone: McToastTone = 'info') {
  if (typeof window === 'undefined' || !message.trim()) return

  window.dispatchEvent(new CustomEvent<{ message: string; tone: McToastTone }>(TOAST_EVENT, { detail: { message, tone } }))
}

function ToastIcon({ tone }: { tone: McToastTone }) {
  switch (tone) {
    case 'ok':
      return <CheckCircle2 size={16} aria-hidden='true' />
    case 'warn':
      return <AlertTriangle size={16} aria-hidden='true' />
    case 'bad':
      return <XCircle size={16} aria-hidden='true' />
    default:
      return <Info size={16} aria-hidden='true' />
  }
}

export function McToastHost() {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

  useEffect(() => {
    const timers = timersRef.current

    const dismiss = (id: string) => {
      const existing = timers.get(id)

      if (existing) {
        clearTimeout(existing)
        timers.delete(id)
      }

      setToasts(current => current.filter(item => item.id !== id))
    }

    const onToast = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string; tone?: McToastTone }>).detail

      if (!detail?.message) return
      const id = crypto.randomUUID()
      const tone: McToastTone = detail.tone ?? 'info'

      setToasts(current => [...current.slice(-3), { id, message: detail.message!, tone }])
      const timer = setTimeout(() => dismiss(id), 4200)

      timers.set(id, timer)
    }

    window.addEventListener(TOAST_EVENT, onToast)

    return () => {
      window.removeEventListener(TOAST_EVENT, onToast)
      timers.forEach(timer => clearTimeout(timer))
      timers.clear()
    }
  }, [])

  const dismissNow = (id: string) => {
    const existing = timersRef.current.get(id)

    if (existing) {
      clearTimeout(existing)
      timersRef.current.delete(id)
    }

    setToasts(current => current.filter(item => item.id !== id))
  }

  return (
    <div className='mc-toast-host' aria-live='polite' aria-relevant='additions text'>
      <AnimatePresence initial={false}>
        {toasts.map(toast => (
          <motion.div
            key={toast.id}
            className='mc-toast'
            data-tone={toast.tone}
            role={toast.tone === 'bad' ? 'alert' : 'status'}
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          >
            <span className='mc-toast-icon'>
              <ToastIcon tone={toast.tone} />
            </span>
            <span className='mc-toast-msg'>{toast.message}</span>
            <button
              type='button'
              className='mc-toast-close'
              aria-label='Dismiss notification'
              onClick={() => dismissNow(toast.id)}
            >
              <X size={14} aria-hidden='true' />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}

export function McModal({
  open,
  onClose,
  title,
  eyebrow,
  size = 'md',
  className,
  children
}: {
  open: boolean
  onClose: () => void
  title: string
  eyebrow?: string
  size?: 'sm' | 'md' | 'lg'
  className?: string
  children: ReactNode
}) {
  const titleId = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current

    if (!dialog) return

    if (open && !dialog.open) {
      dialog.showModal()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  if (!open) return null

  return (
    <dialog
      ref={dialogRef}
      className={`mc-modal mc-v2-modal mc-ui-modal is-${size}${className ? ` ${className}` : ''}`}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={event => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className='mc-modal-body'>
        <button type='button' className='mc-modal-close' aria-label={`Close ${title}`} onClick={onClose}>
          <X size={18} aria-hidden='true' />
        </button>
        {eyebrow && <span className='mc-v2-eyebrow'>{eyebrow}</span>}
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
    </dialog>
  )
}

export function McConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  busy = false,
  onConfirm,
  onClose
}: {
  open: boolean
  title: string
  description: string
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'primary' | 'danger'
  busy?: boolean
  onConfirm: () => void | Promise<void>
  onClose: () => void
}) {
  return (
    <McModal open={open} onClose={onClose} title={title} size='sm'>
      <p className='mc-v2-note'>{description}</p>
      <div className='mc-actions'>
        <button type='button' className='mc-v2-btn' disabled={busy} onClick={onClose}>
          {cancelLabel}
        </button>
        <button
          type='button'
          className={`mc-v2-btn${tone === 'danger' ? ' is-danger' : ' is-primary'}`}
          disabled={busy}
          onClick={() => void onConfirm()}
        >
          {confirmLabel}
        </button>
      </div>
    </McModal>
  )
}

export function McToggleSwitch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  className
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  description?: string
  disabled?: boolean
  className?: string
}) {
  const id = useId()

  return (
    <div className={`mc-toggle${className ? ` ${className}` : ''}`}>
      <button
        id={id}
        type='button'
        role='switch'
        aria-checked={checked}
        disabled={disabled}
        className='mc-toggle-track'
        onClick={() => onChange(!checked)}
      >
        <motion.span
          className='mc-toggle-thumb'
          layout
          transition={{ type: 'spring', stiffness: 520, damping: 34 }}
        />
      </button>
      <label htmlFor={id} className='mc-toggle-copy'>
        <span>{label}</span>
        {description && <small>{description}</small>}
      </label>
    </div>
  )
}

export type McPillTabOption<T extends string = string> = {
  id: T
  label: string
  count?: number
}

export function McPillTabs<T extends string>({
  tabs,
  value,
  onChange,
  layoutId = 'mc-pill-tab-ind',
  ariaLabel,
  className
}: {
  tabs: McPillTabOption<T>[]
  value: T
  onChange: (next: T) => void
  layoutId?: string
  ariaLabel?: string
  className?: string
}) {
  const rowRef = useRef<HTMLDivElement>(null)

  // Counts load after the page and widen the tabs, so the position is checked again then.
  const counts = tabs.map(tab => tab.count ?? 0).join()

  // On phones the row scrolls sideways: keep the open tab in sight when a link or Back opens it.
  useEffect(() => {
    const row = rowRef.current
    const open = row?.querySelector<HTMLElement>("[aria-selected='true']")

    if (!row || !open) return

    const rowBox = row.getBoundingClientRect()
    const openBox = open.getBoundingClientRect()

    if (openBox.left < rowBox.left || openBox.right > rowBox.right) {
      row.scrollLeft += openBox.left - rowBox.left - (rowBox.width - openBox.width) / 2
    }
  }, [value, counts])

  return (
    <div
      ref={rowRef}
      className={`mc-pill-tabs${className ? ` ${className}` : ''}`}
      role='tablist'
      aria-label={ariaLabel}
    >
      {tabs.map(tab => {
        const selected = tab.id === value

        return (
          <button
            key={tab.id}
            type='button'
            role='tab'
            aria-selected={selected}
            className={`mc-pill-tab${selected ? ' is-active' : ''}`}
            onClick={() => onChange(tab.id)}
          >
            {selected && (
              <motion.span
                layoutId={layoutId}
                className='mc-pill-tab-ind'
                transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                aria-hidden='true'
              />
            )}
            <span className='mc-pill-tab-label'>
              {tab.label}
              {typeof tab.count === 'number' && tab.count > 0 && <small>{tab.count}</small>}
            </span>
          </button>
        )
      })}
    </div>
  )
}

export function McSearchField({
  value,
  onChange,
  placeholder = 'Search…',
  ariaLabel,
  shortcut,
  className
}: {
  value: string
  onChange: (next: string) => void
  placeholder?: string
  ariaLabel?: string
  shortcut?: string
  className?: string
}) {
  return (
    <div className={`mc-ui-search${className ? ` ${className}` : ''}`}>
      <Search size={15} className='mc-ui-search-icon' aria-hidden='true' />
      <input
        type='search'
        value={value}
        onChange={event => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
      />
      {value ? (
        <button
          type='button'
          className='mc-ui-search-clear'
          aria-label='Clear search'
          onClick={() => onChange('')}
        >
          <X size={14} aria-hidden='true' />
        </button>
      ) : (
        shortcut && <kbd className='mc-v2-kbd'>{shortcut}</kbd>
      )}
    </div>
  )
}
