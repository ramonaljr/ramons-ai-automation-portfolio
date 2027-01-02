'use client'

import { useEffect, useId, useRef, type ReactNode } from 'react'

import {
  ArrowRight,
  Bell,
  BookOpen,
  Bot,
  Brain,
  Calculator,
  CalendarCheck,
  CalendarDays,
  ChartColumn,
  Check,
  ClipboardList,
  Clock,
  Cpu,
  FileCheck,
  FileSpreadsheet,
  FileText,
  HeartPulse,
  LayoutDashboard,
  Mail,
  Megaphone,
  MessageCircle,
  MessagesSquare,
  OctagonAlert,
  Package,
  PenLine,
  Plug,
  Receipt,
  ScrollText,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  SquareKanban,
  Star,
  Stethoscope,
  Sun,
  User,
  UserCheck,
  Users,
  Wallet,
  Workflow,
  X,
  Zap,
  type LucideIcon
} from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'

import { StatusIcon, type WorkflowStatus } from '@/components/ui/status-icon'

import { useDataset } from './dataset-context'
import type { IconName, NodeSubNode, TaskStatus, ToneKey } from './types'

const RUN_ICON_MAP: Record<IconName, LucideIcon> = {
  user: User,
  clipboard: ClipboardList,
  search: Search,
  pen: PenLine,
  calculator: Calculator,
  shield: ShieldCheck,
  approve: UserCheck,
  mail: Mail,
  file: FileCheck,
  package: Package,
  bell: Bell,
  calendar: CalendarCheck,
  schedule: CalendarDays,
  receipt: Receipt,
  wallet: Wallet,
  book: BookOpen,
  sun: Sun,
  star: Star,
  send: Send,
  message: MessageCircle,
  megaphone: Megaphone
}

const UI_ICON_MAP: Record<string, LucideIcon> = {
  ArrowRight,
  Bell,
  BookOpen,
  Bot,
  Brain,
  Calculator,
  CalendarCheck,
  CalendarDays,
  ChartColumn,
  Check,
  ClipboardList,
  Clock,
  Cpu,
  FileCheck,
  FileSpreadsheet,
  FileText,
  HeartPulse,
  LayoutDashboard,
  Mail,
  Megaphone,
  MessageCircle,
  MessagesSquare,
  OctagonAlert,
  Package,
  PenLine,
  Plug,
  Receipt,
  ScrollText,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  SquareKanban,
  Star,
  Stethoscope,
  Sun,
  User,
  UserCheck,
  Users,
  Wallet,
  Workflow,
  Zap
}

const SUB_NODE_ICON_MAP: Record<NodeSubNode['icon'], LucideIcon> = {
  cpu: Cpu,
  sheet: FileSpreadsheet,
  shield: ShieldCheck,
  file: FileText,
  book: BookOpen
}

export function RunIcon({ name, className }: { name: IconName; className?: string }) {
  switch (name) {
    case 'user':
      return <User className={className} aria-hidden="true" />
    case 'clipboard':
      return <ClipboardList className={className} aria-hidden="true" />
    case 'search':
      return <Search className={className} aria-hidden="true" />
    case 'pen':
      return <PenLine className={className} aria-hidden="true" />
    case 'calculator':
      return <Calculator className={className} aria-hidden="true" />
    case 'shield':
      return <ShieldCheck className={className} aria-hidden="true" />
    case 'approve':
      return <UserCheck className={className} aria-hidden="true" />
    case 'mail':
      return <Mail className={className} aria-hidden="true" />
    case 'file':
      return <FileCheck className={className} aria-hidden="true" />
    case 'package':
      return <Package className={className} aria-hidden="true" />
    case 'bell':
      return <Bell className={className} aria-hidden="true" />
    case 'calendar':
      return <CalendarCheck className={className} aria-hidden="true" />
    case 'schedule':
      return <CalendarDays className={className} aria-hidden="true" />
    case 'receipt':
      return <Receipt className={className} aria-hidden="true" />
    case 'wallet':
      return <Wallet className={className} aria-hidden="true" />
    case 'book':
      return <BookOpen className={className} aria-hidden="true" />
    case 'sun':
      return <Sun className={className} aria-hidden="true" />
    case 'star':
      return <Star className={className} aria-hidden="true" />
    case 'send':
      return <Send className={className} aria-hidden="true" />
    case 'message':
      return <MessageCircle className={className} aria-hidden="true" />
    case 'megaphone':
      return <Megaphone className={className} aria-hidden="true" />
    default:
      return <ClipboardList className={className} aria-hidden="true" />
  }
}

export function UiIcon({ name, className }: { name: string; className?: string }) {
  switch (name) {
    case 'ArrowRight':
      return <ArrowRight className={className} aria-hidden="true" />
    case 'Bell':
      return <Bell className={className} aria-hidden="true" />
    case 'BookOpen':
      return <BookOpen className={className} aria-hidden="true" />
    case 'Bot':
      return <Bot className={className} aria-hidden="true" />
    case 'Brain':
      return <Brain className={className} aria-hidden="true" />
    case 'Calculator':
      return <Calculator className={className} aria-hidden="true" />
    case 'CalendarCheck':
      return <CalendarCheck className={className} aria-hidden="true" />
    case 'CalendarDays':
      return <CalendarDays className={className} aria-hidden="true" />
    case 'ChartColumn':
      return <ChartColumn className={className} aria-hidden="true" />
    case 'Check':
      return <Check className={className} aria-hidden="true" />
    case 'ClipboardList':
      return <ClipboardList className={className} aria-hidden="true" />
    case 'Clock':
      return <Clock className={className} aria-hidden="true" />
    case 'Cpu':
      return <Cpu className={className} aria-hidden="true" />
    case 'FileCheck':
      return <FileCheck className={className} aria-hidden="true" />
    case 'FileSpreadsheet':
      return <FileSpreadsheet className={className} aria-hidden="true" />
    case 'FileText':
      return <FileText className={className} aria-hidden="true" />
    case 'HeartPulse':
      return <HeartPulse className={className} aria-hidden="true" />
    case 'LayoutDashboard':
      return <LayoutDashboard className={className} aria-hidden="true" />
    case 'Mail':
      return <Mail className={className} aria-hidden="true" />
    case 'Megaphone':
      return <Megaphone className={className} aria-hidden="true" />
    case 'MessageCircle':
      return <MessageCircle className={className} aria-hidden="true" />
    case 'MessagesSquare':
      return <MessagesSquare className={className} aria-hidden="true" />
    case 'OctagonAlert':
      return <OctagonAlert className={className} aria-hidden="true" />
    case 'Package':
      return <Package className={className} aria-hidden="true" />
    case 'PenLine':
      return <PenLine className={className} aria-hidden="true" />
    case 'Plug':
      return <Plug className={className} aria-hidden="true" />
    case 'Receipt':
      return <Receipt className={className} aria-hidden="true" />
    case 'ScrollText':
      return <ScrollText className={className} aria-hidden="true" />
    case 'Search':
      return <Search className={className} aria-hidden="true" />
    case 'Send':
      return <Send className={className} aria-hidden="true" />
    case 'Settings':
      return <Settings className={className} aria-hidden="true" />
    case 'ShieldCheck':
      return <ShieldCheck className={className} aria-hidden="true" />
    case 'Sparkles':
      return <Sparkles className={className} aria-hidden="true" />
    case 'SquareKanban':
      return <SquareKanban className={className} aria-hidden="true" />
    case 'Star':
      return <Star className={className} aria-hidden="true" />
    case 'Stethoscope':
      return <Stethoscope className={className} aria-hidden="true" />
    case 'Sun':
      return <Sun className={className} aria-hidden="true" />
    case 'User':
      return <User className={className} aria-hidden="true" />
    case 'UserCheck':
      return <UserCheck className={className} aria-hidden="true" />
    case 'Users':
      return <Users className={className} aria-hidden="true" />
    case 'Wallet':
      return <Wallet className={className} aria-hidden="true" />
    case 'Workflow':
      return <Workflow className={className} aria-hidden="true" />
    case 'Zap':
      return <Zap className={className} aria-hidden="true" />
    default:
      return <Workflow className={className} aria-hidden="true" />
  }
}

export function SubNodeIcon({ name, className }: { name: NodeSubNode['icon']; className?: string }) {
  switch (name) {
    case 'cpu':
      return <Cpu className={className} aria-hidden="true" />
    case 'sheet':
      return <FileSpreadsheet className={className} aria-hidden="true" />
    case 'shield':
      return <ShieldCheck className={className} aria-hidden="true" />
    case 'file':
      return <FileText className={className} aria-hidden="true" />
    case 'book':
      return <BookOpen className={className} aria-hidden="true" />
    default:
      return <Cpu className={className} aria-hidden="true" />
  }
}

export function initialsOf(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() ?? '')
    .join('')
}

export function TaskStatusIcon({ status }: { status: TaskStatus | 'rejected' }) {
  const mapped: WorkflowStatus =
    status === 'waiting'
      ? 'in-review'
      : status === 'working'
        ? 'in-progress'
        : status === 'rejected'
          ? 'blocked'
          : 'done'

  return <StatusIcon status={mapped} size={14} label={null} />
}

export function BadgePill({
  children,
  tone = 'g',
  className = ''
}: {
  children: ReactNode
  tone?: ToneKey
  className?: string
}) {
  const toneClass = tone === 'g' ? '' : `bfs-mk-${tone}`

  return <span className={`bfs-mk ${toneClass} ${className}`}>{children}</span>
}

export function RoleDot({ deptSlug }: { deptSlug: string }) {
  const dataset = useDataset()

  return (
    <i
      className="bfs-hue"
      style={{ background: dataset.deptHues[deptSlug] ?? dataset.canvasTheme.olive }}
      aria-hidden="true"
    />
  )
}

export function FaceAvatar({ name, color, size }: { name: string; color: string; size?: number }) {
  return (
    <span
      className="bfs-face"
      style={{
        background: color,
        width: size ? `${size}px` : undefined,
        height: size ? `${size}px` : undefined
      }}
      aria-hidden="true"
    >
      {initialsOf(name)}
    </span>
  )
}

export function Ring({
  value,
  label,
  color,
  size,
  showPercent = false
}: {
  value: number
  label: string
  color: string
  size?: number
  showPercent?: boolean
}) {
  const clamped = Math.max(0, Math.min(100, value))

  return (
    <span
      className="bfs-ring"
      role="img"
      aria-label={`${clamped}% ${label}`}
      style={size ? { width: `${size}px`, height: `${size}px` } : undefined}
    >
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r="19" />
        <motion.circle
          className="bfs-ring-val"
          cx="22"
          cy="22"
          r="19"
          pathLength={100}
          style={{ stroke: color }}
          initial={{ strokeDashoffset: 100 }}
          animate={{ strokeDashoffset: 100 - clamped }}
          transition={{ duration: 0.9, ease: [0.2, 0.8, 0.2, 1] }}
        />
      </svg>
      <b>
        {clamped}
        {showPercent ? '%' : ''}
      </b>
    </span>
  )
}

export function Sparkline({ values, bars = false }: { values: number[]; bars?: boolean }) {
  const max = Math.max(...values, 1)

  if (bars) {
    return (
      <svg className="bfs-spark" viewBox="0 0 70 40" aria-hidden="true">
        {values.map((val, idx) => {
          const height = (val / max) * 36

          return (
            <rect
              key={`${idx}-${val}`}
              x={idx * 10 + 1}
              y={38 - height}
              width="7"
              height={Math.max(height, 2)}
              rx="3"
            />
          )
        })}
      </svg>
    )
  }

  const points = values
    .map((val, idx) => {
      const x = values.length > 1 ? 3 + (idx * 64) / (values.length - 1) : 35
      const y = 36 - (val / max) * 30

      return `${x} ${y}`
    })
    .join('L')

  return (
    <svg className="bfs-spark" viewBox="0 0 70 40" aria-hidden="true">
      <path pathLength={1} d={`M${points}`} />
    </svg>
  )
}

export type PillOption<T extends string = string> = {
  id: T
  label: string
}

export function PillTabs<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  ariaLabel
}: {
  options: PillOption<T>[]
  value: T
  onChange: (next: T) => void
  layoutId: string
  ariaLabel: string
}) {
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (options.length === 0) return
    const currentIndex = options.findIndex(option => option.id === value)
    let nextIndex = -1

    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % options.length
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + options.length) % options.length
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = options.length - 1
    }

    if (nextIndex >= 0) {
      event.preventDefault()
      onChange(options[nextIndex].id)
      const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')

      buttons[nextIndex]?.focus()
    }
  }

  return (
    <div className="bfs-seg" role="tablist" aria-label={ariaLabel} onKeyDown={handleKeyDown}>
      {options.map(option => {
        const active = option.id === value

        return (
          <button
            key={option.id}
            type="button"
            role="tab"
            tabIndex={active ? 0 : -1}
            aria-selected={active}
            onClick={() => onChange(option.id)}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                className="bfs-seg-pill"
                transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                aria-hidden="true"
              />
            )}
            <span className="bfs-seg-label">{option.label}</span>
          </button>
        )
      })}
    </div>
  )
}

export function ToggleSwitch({
  label,
  checked,
  onToggle,
  locked = false
}: {
  label: string
  checked: boolean
  onToggle: () => void
  locked?: boolean
}) {
  return (
    <button
      type="button"
      className="bfs-sw"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-locked={locked ? 'true' : undefined}
      onClick={onToggle}
    >
      <i aria-hidden="true" />
    </button>
  )
}

export function PageHeader({
  title,
  description,
  actions
}: {
  title: string
  description: string
  actions?: ReactNode
}) {
  return (
    <div className="bfs-top">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions ?? <span className="bfs-tag">Sample data</span>}
    </div>
  )
}

export function SearchField({
  value,
  onChange,
  placeholder,
  ariaLabel
}: {
  value: string
  onChange: (next: string) => void
  placeholder: string
  ariaLabel?: string
}) {
  return (
    <label className="bfs-fnd">
      <Search aria-hidden="true" />
      <span className="bfs-sr">{ariaLabel ?? placeholder}</span>
      <input
        type="search"
        value={value}
        onChange={event => onChange(event.target.value)}
        placeholder={placeholder}
      />
    </label>
  )
}

export function KpiCard({
  title,
  value,
  detail,
  visual
}: {
  title: string
  value: ReactNode
  detail: ReactNode
  visual?: ReactNode
}) {
  return (
    <section className={`bfs-card bfs-kpi ${visual ? '' : 'bfs-kpi-flat'}`}>
      <h2>{title}</h2>
      <div className="bfs-big">{value}</div>
      <p>{detail}</p>
      {visual}
    </section>
  )
}

export function EmptyNotice({ text }: { text: string }) {
  return <p className="bfs-nil">{text}</p>
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  maxWidth = 520
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  children: ReactNode
  footer?: ReactNode
  maxWidth?: number
}) {
  const titleId = useId()
  const descId = useId()
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const onCloseRef = useRef(onClose)
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return

    const previousActive = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow

    document.body.style.overflow = 'hidden'
    closeRef.current?.focus({ preventScroll: true })

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
      }
    }

    window.addEventListener('keydown', onKeyDown)

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
      previousActive?.focus?.({ preventScroll: true })
    }
  }, [open])

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="bfs-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.18 }}
          onPointerDown={event => {
            if (event.target === event.currentTarget) onClose()
          }}
        >
          <motion.div
            className="bfs-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={description ? descId : undefined}
            style={{ maxWidth: `${maxWidth}px` }}
            initial={reduceMotion ? { opacity: 1 } : { opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: reduceMotion ? 0 : 0.24, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <div className="bfs-modal-head">
              <div>
                <h2 id={titleId}>{title}</h2>
                {description && <p id={descId}>{description}</p>}
              </div>
              <button
                ref={closeRef}
                type="button"
                className="bfs-modal-close"
                aria-label="Close dialog"
                onClick={onClose}
              >
                <X aria-hidden="true" />
              </button>
            </div>
            <div className="bfs-modal-body">{children}</div>
            {footer && <div className="bfs-modal-foot">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
