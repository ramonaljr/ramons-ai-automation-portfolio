'use client'

import { useState, type CSSProperties, type KeyboardEvent } from 'react'

import './tool-picker.css'

import { ToolMark } from '@/components/landing/tool-stack-section'
import { toolNamed } from '@/lib/portfolio'

/**
 * Pick a workflow, see what it touches (2026-12-20).
 *
 * Sits above the logo marquee in Services. Five of the built systems as tabs;
 * below them, every tool those five use, with the chosen workflow's tools lit
 * in their brand colour and the rest dimmed, and the workflow's steps in order.
 * Tools and steps come from each case study's `integrations` and
 * `logicSummary`, shortened; keep them in step when a build changes.
 */

type PickerWorkflow = {
  key: string
  label: string
  platform: string
  tools: string[]
  steps: string[]
}

const WORKFLOWS: PickerWorkflow[] = [
  {
    key: 'invoice-approval',
    label: 'Invoice approval',
    platform: 'n8n',
    tools: ['n8n', 'Gmail', 'OpenAI', 'Airtable', 'Slack', 'QuickBooks'],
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
    tools: ['n8n', 'WhatsApp', 'OpenAI', 'Airtable', 'Slack', 'Gmail', 'Google Drive'],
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
    tools: ['n8n', 'Airtable', 'Gmail', 'Slack', 'OpenAI'],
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
    tools: ['n8n', 'VAPI', 'Google Calendar', 'Airtable'],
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
    tools: ['Make', 'Gmail', 'Gemini', 'Google Drive', 'Google Sheets'],
    steps: [
      'Email labelled To File',
      'AI names each file',
      'Filed in Drive',
      'Logged in Sheets',
      'Receipt to the sender'
    ]
  }
]

/** Every tool the five use, platforms first, each once, in first-seen order. */
const ALL_TOOLS = [
  'n8n',
  'Make',
  ...WORKFLOWS.flatMap(w => w.tools).filter(name => name !== 'n8n' && name !== 'Make')
].filter((name, index, all) => all.indexOf(name) === index)

export function ToolPicker() {
  const [active, setActive] = useState(0)
  const workflow = WORKFLOWS[active]

  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const next = (active + (event.key === 'ArrowRight' ? 1 : -1) + WORKFLOWS.length) % WORKFLOWS.length

    setActive(next)
    document.getElementById(`tp-tab-${WORKFLOWS[next].key}`)?.focus()
  }

  return (
    <div className='tp'>
      <div className='tp-intro'>
        <p className='label-quiet'>One system, several tools</p>
        <p className='tp-blurb'>Pick a workflow and the tools it connects light up.</p>
      </div>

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
            onClick={() => setActive(index)}
          >
            <ToolMark tool={toolNamed(item.platform)} size={14} />
            {item.label}
          </button>
        ))}
      </div>

      <div id='tp-panel' role='tabpanel' aria-labelledby={`tp-tab-${workflow.key}`} className='tp-panel'>
        <ul className='tp-tools' aria-label={`Tools used by ${workflow.label}`}>
          {ALL_TOOLS.map(name => {
            const lit = workflow.tools.includes(name)

            return (
              <li key={name} className='tp-tool' data-lit={lit || undefined} aria-hidden={!lit || undefined}>
                <ToolMark tool={toolNamed(name)} size={18} />
                {name}
              </li>
            )
          })}
        </ul>

        <ol className='tp-steps' key={workflow.key} aria-label={`${workflow.label}, step by step`}>
          {workflow.steps.map((step, index) => (
            <li key={step} style={{ '--i': index } as CSSProperties}>
              {step}
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}
