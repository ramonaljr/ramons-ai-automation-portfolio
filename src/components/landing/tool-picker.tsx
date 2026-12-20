'use client'

import { useEffect, useState, type CSSProperties, type KeyboardEvent } from 'react'

import './tool-picker.css'

import { useInView } from '@/components/landing/motion'
import { ToolMark } from '@/components/landing/tool-stack-section'
import { toolNamed } from '@/lib/portfolio'

/**
 * Pick a workflow, see what it touches (2026-12-20, hub layout the same day).
 *
 * Sits above the logo marquee in Services. The platform the chosen workflow
 * runs on sits in the middle; every other tool the five workflows use orbits
 * it on two rings. The chosen workflow's tools light up in their brand colour,
 * their lines draw in from the hub and a pulse runs along them; the rest stay
 * grey. The tabs advance on their own while the hub is on screen, until the
 * reader picks one or points at it (never with reduced motion).
 *
 * Tools and steps come from each case study's `integrations` and
 * `logicSummary`, shortened; keep them in step when a build changes.
 */

type PickerWorkflow = {
  key: string
  label: string
  platform: 'n8n' | 'Make'
  tools: string[]
  steps: string[]
}

const WORKFLOWS: PickerWorkflow[] = [
  {
    key: 'invoice-approval',
    label: 'Invoice approval',
    platform: 'n8n',
    tools: ['Gmail', 'OpenAI', 'Airtable', 'Slack', 'QuickBooks'],
    steps: [
      'Invoice email in',
      'AI reads it',
      'Matched to PO and delivery',
      'Approved in Slack',
      'Bill added to QuickBooks'
    ]
  },
  {
    key: 'whatsapp-support',
    label: 'WhatsApp support',
    platform: 'n8n',
    tools: ['WhatsApp', 'OpenAI', 'Airtable', 'Slack', 'Gmail', 'Google Drive'],
    steps: [
      'Customer messages',
      'Policies and order looked up',
      'Answer sent',
      'Refunds go to a person',
      'Conversation logged'
    ]
  },
  {
    key: 'lead-follow-up',
    label: 'Lead follow-up',
    platform: 'n8n',
    tools: ['Airtable', 'OpenAI', 'Slack', 'Gmail'],
    steps: [
      'Website enquiry',
      'AI reads and scores it',
      'Rep assigned',
      'Personal reply sent',
      'Manager alerted after 15 min'
    ]
  },
  {
    key: 'appointment-booking',
    label: 'Appointment booking',
    platform: 'n8n',
    tools: ['VAPI', 'Google Calendar', 'Airtable'],
    steps: [
      'Caller asks for a time',
      'Calendar checked',
      'Booked, moved or cancelled',
      'Confirmed on the call',
      'Result saved'
    ]
  },
  {
    key: 'document-filing',
    label: 'Document filing',
    platform: 'Make',
    tools: ['Gmail', 'Gemini', 'Google Drive', 'Google Sheets'],
    steps: [
      'Email labelled To File',
      'AI names each file',
      'Filed in Drive',
      'Logged in Sheets',
      'Receipt to the sender'
    ]
  }
]

/** The inner ring holds the tools most workflows share, on the diagonals;
 *  the outer ring holds the rest at hand-picked angles that keep clear of
 *  the diagonals (degrees, clockwise from three o'clock). */
const INNER = ['OpenAI', 'Airtable', 'Gmail', 'Slack']

const OUTER: [string, number][] = [
  ['Google Sheets', -90],
  ['QuickBooks', -18],
  ['WhatsApp', 18],
  ['Google Drive', 75],
  ['VAPI', 105],
  ['Google Calendar', 162],
  ['Gemini', 198]
]

/** Two layouts, one viewBox each: wide for desktop, near-square for phones. */
const LAYOUTS = {
  wide: { w: 1000, h: 560, inner: [195, 150], outer: [420, 222] },
  tall: { w: 1000, h: 1080, inner: [300, 290], outer: [420, 450] }
} as const

type LayoutKey = keyof typeof LAYOUTS

function place(layout: LayoutKey) {
  const { w, h, inner, outer } = LAYOUTS[layout]

  const at = (name: string, [rx, ry]: readonly number[], deg: number) => {
    const a = (deg * Math.PI) / 180

    // Rounded so the server's and the browser's floats agree (hydration).
    return { name, x: Math.round(w / 2 + rx * Math.cos(a)), y: Math.round(h / 2 + ry * Math.sin(a)) }
  }

  return [
    ...INNER.map((name, i) => at(name, inner, -135 + i * 90)),
    ...OUTER.map(([name, deg]) => at(name, outer, deg))
  ]
}

const POINTS = { wide: place('wide'), tall: place('tall') }

const AUTOPLAY_MS = 5200

/** Fixed ids: there is one picker on the page. */
const gradientId = (layout: LayoutKey, name: string) => `tp-${layout}-${name.replace(/\W/g, '')}`

function Edges({ layout, lit }: { layout: LayoutKey; lit: string[] }) {
  const { w, h } = LAYOUTS[layout]
  const cx = w / 2
  const cy = h / 2

  return (
    <svg className='tp-edges' data-layout={layout} viewBox={`0 0 ${w} ${h}`} aria-hidden='true'>
      <defs>
        {POINTS[layout].map(p => (
          <linearGradient
            key={p.name}
            id={gradientId(layout, p.name)}
            gradientUnits='userSpaceOnUse'
            x1={cx}
            y1={cy}
            x2={p.x}
            y2={p.y}
          >
            <stop offset='0' className='tp-stop-hub' />
            <stop offset='1' style={{ stopColor: toolNamed(p.name).color }} />
          </linearGradient>
        ))}
      </defs>
      {POINTS[layout].map(p => {
        const order = lit.indexOf(p.name)
        const stroke = `url(#${gradientId(layout, p.name)})`

        return (
          <g
            key={p.name}
            data-lit={order >= 0 || undefined}
            style={{ '--o': String(Math.max(order, 0)) } as CSSProperties}
          >
            <line className='tp-edge-base' x1={cx} y1={cy} x2={p.x} y2={p.y} />
            {order >= 0 && (
              <>
                <line className='tp-edge-lit' x1={cx} y1={cy} x2={p.x} y2={p.y} pathLength={1} stroke={stroke} />
                <line className='tp-edge-pulse' x1={cx} y1={cy} x2={p.x} y2={p.y} pathLength={1} stroke={stroke} />
              </>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export function ToolPicker() {
  const { ref, inView } = useInView<HTMLDivElement>(0.3)
  const [active, setActive] = useState(0)
  const [held, setHeld] = useState(false)
  const [picked, setPicked] = useState(false)
  const workflow = WORKFLOWS[active]
  const playing = inView && !held && !picked

  useEffect(() => {
    if (!playing || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = window.setTimeout(() => setActive(current => (current + 1) % WORKFLOWS.length), AUTOPLAY_MS)

    return () => window.clearTimeout(timer)
  }, [playing, active])

  const pick = (index: number) => {
    setPicked(true)
    setActive(index)
  }

  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const next = (active + (event.key === 'ArrowRight' ? 1 : -1) + WORKFLOWS.length) % WORKFLOWS.length

    pick(next)
    document.getElementById(`tp-tab-${WORKFLOWS[next].key}`)?.focus()
  }

  return (
    <div className='tp'>
      <div className='tp-intro'>
        <p className='label-quiet'>One system, several tools</p>
        <p className='tp-blurb'>Pick a workflow and the tools it connects light up.</p>
      </div>

      <div
        ref={ref}
        className='tp-stage'
        data-in={inView || undefined}
        data-playing={playing || undefined}
        onPointerEnter={() => setHeld(true)}
        onPointerLeave={() => setHeld(false)}
      >
        <div
          id='tp-panel'
          role='tabpanel'
          aria-labelledby={`tp-tab-${workflow.key}`}
          className='tp-hub'
          key={workflow.key}
        >
          <Edges layout='wide' lit={workflow.tools} />
          <Edges layout='tall' lit={workflow.tools} />

          <div className='tp-core'>
            <span className='tp-core-glow' aria-hidden='true' />
            <span className='tp-core-face'>
              <ToolMark tool={toolNamed(workflow.platform)} size={30} />
              <span className='tp-core-label'>Runs on {workflow.platform}</span>
            </span>
          </div>

          <ul className='tp-nodes' aria-label={`Tools ${workflow.label} connects`}>
            {POINTS.wide.map((p, index) => {
              const tall = POINTS.tall[index]
              const order = workflow.tools.indexOf(p.name)
              const lit = order >= 0

              return (
                <li
                  key={p.name}
                  className='tp-node'
                  data-lit={lit || undefined}
                  aria-hidden={!lit || undefined}
                  style={
                    {
                      '--xw': `${p.x / 10}%`,
                      '--yw': `${((p.y / LAYOUTS.wide.h) * 100).toFixed(2)}%`,
                      '--xt': `${tall.x / 10}%`,
                      '--yt': `${((tall.y / LAYOUTS.tall.h) * 100).toFixed(2)}%`,
                      '--o': String(Math.max(order, 0))
                    } as CSSProperties
                  }
                >
                  <span className='tp-node-face'>
                    <ToolMark tool={toolNamed(p.name)} size={22} />
                    <span className='tp-check' aria-hidden='true'>
                      <svg viewBox='0 0 12 12'>
                        <path d='M3 6.2 5 8.2 9 3.8' />
                      </svg>
                    </span>
                  </span>
                  <span className='tp-node-label'>{p.name}</span>
                </li>
              )
            })}
          </ul>
        </div>

        <ol className='tp-caption' key={`${workflow.key}-steps`} aria-label={`${workflow.label}, step by step`}>
          {workflow.steps.map((step, index) => (
            <li key={step} style={{ '--i': index } as CSSProperties}>
              {step}
            </li>
          ))}
        </ol>

        <div className='tp-tabs' role='tablist' aria-label='Choose a workflow' onKeyDown={onTabKey}>
          {WORKFLOWS.map((item, index) => (
            <button
              key={item.key}
              id={`tp-tab-${item.key}`}
              type='button'
              role='tab'
              className='tp-tab'
              aria-selected={index === active}
              aria-controls='tp-panel'
              tabIndex={index === active ? 0 : -1}
              onClick={() => pick(index)}
            >
              {item.label}
              {index === active && <span className='tp-tab-progress' aria-hidden='true' />}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
