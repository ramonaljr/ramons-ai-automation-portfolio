'use client'

import { useRef, useState } from 'react'

import { NavigationMenu } from '@base-ui/react/navigation-menu'
import {
  AudioLines,
  Blocks,
  Bot,
  BriefcaseBusiness,
  ChevronDown,
  CircleHelp,
  FileSearch,
  Footprints,
  ListChecks,
  PanelsTopLeft,
  ReceiptText,
  UserRound,
  UsersRound,
  Workflow,
  type LucideIcon
} from 'lucide-react'
import { motion } from 'motion/react'

import { ArrowRight, ICON_STROKE, pillSpring } from '@/components/landing/motion'
import type { NavEntry, NavIcon, NavItem } from '@/lib/nav-menu'

const ICONS: Record<NavIcon, LucideIcon> = {
  workflow: Workflow,
  website: PanelsTopLeft,
  agents: Bot,
  person: UserRound,
  career: BriefcaseBusiness,
  steps: Footprints,
  question: CircleHelp,
  leads: UsersRound,
  finance: ReceiptText,
  process: ListChecks,
  documents: FileSearch,
  apps: Blocks,
  voice: AudioLines
}

type Here = 'page' | 'location' | undefined
type ResolveHref = (href: string) => string

const LINK_CLASS =
  'site-nav-link text-fine text-ink-2 hover:bg-ink/5 hover:text-ink relative isolate flex items-center gap-1 rounded-full px-2.5 py-2 transition-colors duration-200 lg:px-3.5'

function ItemIcon({ icon }: { icon?: NavIcon }) {
  if (!icon) return null

  const Icon = ICONS[icon]

  return (
    <span className='nav-item-icon' aria-hidden='true'>
      <Icon size={18} strokeWidth={ICON_STROKE} />
    </span>
  )
}

function ItemText({ item }: { item: NavItem }) {
  return (
    <span className='nav-item-text'>
      <span className='nav-item-title'>
        {item.title}
        {item.badge && <em>{item.badge}</em>}
      </span>
      <span className='nav-item-desc'>{item.description}</span>
    </span>
  )
}

/** The picture beside the Portfolio rows. It follows the row being pointed at. */
function WorkPreview({ item }: { item: NavItem }) {
  return (
    <div className='nav-preview' aria-hidden='true'>
      {item.image ? (
        <img key={item.image} src={item.image} alt='' data-fit={item.image.endsWith('.svg') ? 'contain' : undefined} />
      ) : (
        <ol key={item.title}>
          {['Plan', 'Work', 'Check', 'Approve'].map(step => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}
    </div>
  )
}

function MenuPanel({ entry, resolveHref }: { entry: NavEntry; resolveHref: ResolveHref }) {
  const [shown, setShown] = useState(0)
  const menu = entry.menu

  if (!menu) return null

  return (
    <div className='nav-panel' data-layout={menu.layout}>
      <ul>
        {menu.items.map((item, index) => (
          <li key={item.href}>
            <NavigationMenu.Link
              href={resolveHref(item.href)}
              closeOnClick
              className='nav-item'
              data-shown={(menu.layout === 'work' && index === shown) || undefined}
              onPointerEnter={() => setShown(index)}
              onFocus={() => setShown(index)}
            >
              <ItemIcon icon={item.icon} />
              <ItemText item={item} />
            </NavigationMenu.Link>
          </li>
        ))}
      </ul>

      {menu.layout === 'work' && <WorkPreview item={menu.items[shown]} />}

      {menu.more && (
        <NavigationMenu.Link href={resolveHref(menu.more.href)} closeOnClick className='nav-more'>
          {menu.more.label}
          <ArrowRight size={14} />
        </NavigationMenu.Link>
      )}
    </div>
  )
}

/**
 * The header's links from tablet width up.
 *
 * Links with more behind them open a panel on hover. A mouse click still goes
 * to the link's own page or section, as it did before the panels; a tap or a
 * key press opens the panel instead, since neither can hover. One panel is
 * shared, so moving along the bar slides it across rather than closing and
 * reopening it.
 */
export function NavDesktop({
  entries,
  current,
  resolveHref,
  reduced
}: {
  entries: NavEntry[]
  current: (entry: NavEntry) => Here
  resolveHref: ResolveHref
  reduced: boolean
}) {
  const [value, setValue] = useState<string | null>(null)
  const pointer = useRef('')

  // The link just clicked with a mouse. A quick click lands before the hover
  // delay is up, so its panel would open over the section it scrolled to; it
  // stays shut until the pointer leaves the link.
  const clicked = useRef<string | null>(null)

  const pill = (
    <motion.span
      layoutId='site-nav-active'
      className='site-nav-pill absolute inset-0 -z-10 rounded-full'
      transition={reduced ? { duration: 0 } : pillSpring}
      aria-hidden='true'
    />
  )

  return (
    <NavigationMenu.Root
      value={value}
      onValueChange={next => {
        if (next === null || next !== clicked.current) setValue(next as string | null)
      }}
      delay={60}
      closeDelay={140}
      aria-label='Main'
      className='hidden md:block'
      render={<div />}
    >
      <NavigationMenu.List className='flex items-center gap-0.5 lg:gap-1'>
        {entries.map(entry => {
          const here = current(entry)
          const href = resolveHref(entry.href ?? entry.hash ?? '/')

          return (
            <NavigationMenu.Item key={entry.label} value={entry.label}>
              {entry.menu ? (
                <>
                  <NavigationMenu.Trigger
                    nativeButton={false}
                    render={<a href={href} />}
                    aria-current={here}
                    className={LINK_CLASS}
                    onPointerDown={event => {
                      pointer.current = event.pointerType
                    }}
                    onPointerLeave={() => {
                      clicked.current = null
                    }}
                    onKeyDown={() => {
                      pointer.current = 'key'
                      clicked.current = null
                    }}
                    onClick={event => {
                      if (pointer.current === 'mouse') {
                        event.preventBaseUIHandler()
                        clicked.current = entry.label
                        setValue(null)
                      } else {
                        event.preventDefault()
                      }
                    }}
                  >
                    {here && pill}
                    {entry.label}
                    <NavigationMenu.Icon className='nav-chevron'>
                      <ChevronDown size={13} strokeWidth={2} aria-hidden='true' />
                    </NavigationMenu.Icon>
                  </NavigationMenu.Trigger>
                  <NavigationMenu.Content className='nav-content'>
                    <MenuPanel entry={entry} resolveHref={resolveHref} />
                  </NavigationMenu.Content>
                </>
              ) : (
                <NavigationMenu.Link href={href} aria-current={here} className={LINK_CLASS}>
                  {here && pill}
                  {entry.label}
                </NavigationMenu.Link>
              )}
            </NavigationMenu.Item>
          )
        })}
      </NavigationMenu.List>

      <NavigationMenu.Portal>
        <NavigationMenu.Positioner
          className='nav-positioner'
          positionMethod='fixed'
          sideOffset={16}
          collisionPadding={16}
        >
          <NavigationMenu.Popup className='nav-popup'>
            <NavigationMenu.Viewport className='nav-viewport' />
          </NavigationMenu.Popup>
        </NavigationMenu.Positioner>
      </NavigationMenu.Portal>
    </NavigationMenu.Root>
  )
}

/** One folding group in the phone menu, with the same rows as the desktop panel. */
export function MobileNavGroup({
  entry,
  here,
  open,
  onToggle,
  onNavigate,
  resolveHref
}: {
  entry: NavEntry
  here: Here
  open: boolean
  onToggle: () => void
  onNavigate: () => void
  resolveHref: ResolveHref
}) {
  const id = `site-nav-${entry.label.toLowerCase()}`
  const menu = entry.menu

  if (!menu) return null

  return (
    <div className='nav-group' data-open={open || undefined}>
      <button
        type='button'
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        data-here={here}
        className='nav-group-button text-fine'
      >
        {entry.label}
        <ChevronDown size={16} strokeWidth={ICON_STROKE} aria-hidden='true' />
      </button>
      <div id={id} inert={!open} className='nav-group-body'>
        <ul>
          {menu.items.map(item => (
            <li key={item.href}>
              <a href={resolveHref(item.href)} onClick={onNavigate} className='nav-item'>
                <ItemIcon icon={item.icon} />
                <ItemText item={item} />
              </a>
            </li>
          ))}
          {menu.more && (
            <li>
              <a href={resolveHref(menu.more.href)} onClick={onNavigate} className='nav-more'>
                {menu.more.label}
                <ArrowRight size={14} />
              </a>
            </li>
          )}
        </ul>
      </div>
    </div>
  )
}
