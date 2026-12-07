'use client'

import { useState, type FormEvent } from 'react'

import { Compass, Send, Sparkles, X } from 'lucide-react'

import type { MissionTemplate } from '@/lib/mission-control/missions'

import { useMissionControl } from './mission-control-context'

type DrawerTemplate =
  | MissionTemplate
  | 'outbound_prospecting'
  | 'pre_call_brief'
  | 'post_call_proposal'
  | 'support_triage'

const slashShortcuts: { cmd: string; template: DrawerTemplate; label: string; placeholder: string }[] = [
  { cmd: '/mission', template: 'custom_mission', label: 'Nash plans it', placeholder: 'Describe the outcome and Nash proposes the steps' },
  { cmd: '/brief', template: 'founder_brief', label: 'Founder brief', placeholder: 'Daily executive brief' },
  { cmd: '/kickoff', template: 'client_kickoff', label: 'Client kickoff', placeholder: 'Kickoff for Acme Corp' },
  { cmd: '/lead', template: 'lead_review', label: 'Lead review', placeholder: 'Qualify inbound lead' },
  { cmd: '/outbound', template: 'outbound_prospecting', label: 'Outbound prospecting', placeholder: 'Build target account list and outreach' },
  { cmd: '/precall', template: 'pre_call_brief', label: 'Pre-call brief', placeholder: 'Prepare discovery call dossier' },
  { cmd: '/proposal', template: 'post_call_proposal', label: 'Post-call proposal', placeholder: 'Draft SOW & proposal from call notes' },
  { cmd: '/billing', template: 'milestone_billing', label: 'Milestone billing', placeholder: 'Review Q4 milestone billing' },
  { cmd: '/support', template: 'support_triage', label: 'Support triage', placeholder: 'Triage urgent client support ticket' },
  { cmd: '/campaign', template: 'content_campaign', label: 'Content campaign', placeholder: 'LinkedIn case study campaign' },
  { cmd: '/audit', template: 'ops_audit', label: 'Ops audit', placeholder: 'Weekly SOP & SLA audit' },
  { cmd: '/recovery', template: 'automation_recovery', label: 'Automation recovery', placeholder: 'Investigate failed n8n run' }
]

export function CommandDrawer({
  onNavigateMissions
}: {
  onNavigateMissions: () => void
}) {
  const { missionsData, pendingActionsCount, busy, submitMissionCommand, selectMission } = useMissionControl()
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState('')
  const [error, setError] = useState('')

  const missions = missionsData?.missions ?? []
  const allAssignments = missions.flatMap(m => (m.lifecycle === 'active' ? m.assignments : []))
  const submittedCount = allAssignments.filter(a => a.status === 'submitted').length
  const blockedCount = allAssignments.filter(a => a.status === 'blocked' || a.status === 'returned').length
  const approvalsCount = pendingActionsCount ?? 0

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const raw = input.trim()

    if (!raw || busy) return
    setError('')

    const lower = raw.toLowerCase()
    const matched = slashShortcuts.find(s => lower === s.cmd || lower.startsWith(s.cmd + ' '))
    const template: DrawerTemplate = matched ? matched.template : 'custom_mission'
    const rest = matched ? raw.slice(matched.cmd.length).trim() : raw
    const title = (rest || matched?.label || 'Custom objective').slice(0, 180)
    const objective = rest || `Execute ${matched?.label ?? 'custom objective'} via Mission Control.`

    const result = await submitMissionCommand({
      action: 'create',
      requestId: crypto.randomUUID(),
      template,
      title,
      objective
    })

    if (!result.ok) {
      setError(result.error || 'Could not launch mission.')

      return
    }

    const newest = result.data?.missions[0]

    if (newest) selectMission(newest.id)
    setInput('')
    setOpen(false)
    onNavigateMissions()
  }

  return (
    <>
      <button
        type='button'
        className='mc-fab'
        aria-label='Open Chief of Staff command drawer'
        aria-expanded={open}
        title='Nash · Quick Command'
        onClick={() => setOpen(true)}
      >
        <Compass size={22} aria-hidden='true' />
      </button>

      {open && (
        <div
          className='mc-drawer-backdrop'
          onClick={e => {
            if (e.target === e.currentTarget) setOpen(false)
          }}
        >
          <aside className='mc-drawer' aria-label='Chief of Staff command drawer'>
            <header className='mc-drawer-head'>
              <div>
                <span>CHIEF OF STAFF · NASH</span>
                <h3>Quick Mission Dispatch</h3>
              </div>
              <button type='button' className='mc-modal-close' aria-label='Close drawer' onClick={() => setOpen(false)}>
                <X size={18} />
              </button>
            </header>

            <div className='mc-drawer-stats'>
              <span>
                <b>{submittedCount}</b> awaiting review
              </span>
              <span>
                <b>{blockedCount}</b> blocked
              </span>
              <span>
                <b>{approvalsCount}</b> approvals
              </span>
              <button
                type='button'
                className='mc-btn-ghost'
                onClick={() => {
                  setOpen(false)
                  onNavigateMissions()
                }}
              >
                Open Missions
              </button>
            </div>

            <div className='mc-drawer-chips'>
              <p className='mc-note'>
                <Sparkles size={13} aria-hidden='true' /> Pick a slash command or type any objective for Nash to plan:
              </p>
              <div className='mc-drawer-chip-list'>
                {slashShortcuts.map(s => (
                  <button
                    key={s.cmd}
                    type='button'
                    className='mc-drawer-chip'
                    onClick={() => setInput(`${s.cmd} ${s.placeholder}`)}
                  >
                    <code>{s.cmd}</code>
                    <span>{s.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {error && (
              <p className='mc-live-alert' role='alert'>
                {error}
              </p>
            )}

            <form className='mc-drawer-form' onSubmit={e => void handleSubmit(e)}>
              <textarea
                rows={3}
                value={input}
                onChange={e => setInput(e.target.value)}
                placeholder='Type /mission, /brief, /kickoff, /outbound, /proposal, /support, or any objective…'
                aria-label='Mission command'
                maxLength={1200}
              />
              <button type='submit' className='mc-btn-primary' disabled={busy || !input.trim()}>
                <Send size={14} aria-hidden='true' />
                <span>Launch Mission</span>
              </button>
            </form>
          </aside>
        </div>
      )}
    </>
  )
}
