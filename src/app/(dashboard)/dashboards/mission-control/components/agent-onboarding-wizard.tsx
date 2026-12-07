'use client'

import { useEffect, useState } from 'react'

import { Check, ClipboardCopy, Download, RefreshCw, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { ProvisioningPack } from '@/lib/mission-control/agent-pack'
import {
  agentSaveSchema,
  agentToolPolicyFor,
  approvedTools,
  evaluateCheckGate,
  slugFromName,
  type AgentModelTier,
  type AgentRosterEntry
} from '@/lib/mission-control/agents'

import { requestPack, sendOnboardingCommand } from './use-agent-roster'

type Draft = {
  displayName: string
  slug: string
  department: string
  instructions: string
  tools: string[]
  modelTier: AgentModelTier
  tokenBudget: string
  costBudget: string
}

const emptyDraft: Draft = {
  displayName: '',
  slug: '',
  department: '',
  instructions: '',
  tools: [],
  modelTier: 'reasoning',
  tokenBudget: '',
  costBudget: ''
}

const steps = ['Role', 'Instructions', 'Tools', 'Model and budget', 'Provision'] as const

function fromAgent(agent: AgentRosterEntry | undefined): Draft {
  if (!agent) return emptyDraft

  return {
    displayName: agent.displayName,
    slug: agent.slug,
    department: agent.department,
    instructions: '',
    tools: agent.toolAllowlist,
    modelTier: agent.modelTier,
    tokenBudget: agent.dailyTokenBudget ? String(agent.dailyTokenBudget) : '',
    costBudget: agent.dailyCostBudgetUsd ? String(agent.dailyCostBudgetUsd) : ''
  }
}

function numberOrNull(value: string) {
  const trimmed = value.trim()

  return trimmed === '' ? null : Number(trimmed)
}

function checkRow(label: string, ok: boolean | undefined) {
  return (
    <li key={label} data-ok={ok === undefined ? 'unknown' : ok ? 'yes' : 'no'}>
      <span aria-hidden='true'>{ok === undefined ? '-' : ok ? 'ok' : 'x'}</span> {label}
    </li>
  )
}

// The onboarding wizard: role, instructions, tools (the ten approved only), model tier and budget,
// then the provisioning pack and the check gate. Provisioning stays an owner-run script, so this
// screen never reaches the Hermes host: it saves the draft, shows the pack and activates only when
// the worker has reported a fresh passing check.
export function AgentOnboardingWizard({
  agents,
  resumeAgentId,
  onChanged,
  onClose
}: {
  agents: AgentRosterEntry[]
  resumeAgentId: string | null
  onChanged: () => void
  onClose: () => void
}) {
  const resumed = agents.find(agent => agent.id === resumeAgentId)
  const [draft, setDraft] = useState<Draft>(() => fromAgent(resumed))
  const [step, setStep] = useState<number>(resumed ? steps.length - 1 : 0)
  const [savedId, setSavedId] = useState<string | null>(resumed?.id ?? null)
  const [pack, setPack] = useState<ProvisioningPack | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [slugEdited, setSlugEdited] = useState(Boolean(resumed))

  // A resumed agent's instructions are not in the roster; load them from the saved pack source.
  useEffect(() => {
    if (!resumeAgentId) return
    let active = true

    requestPack(resumeAgentId)
      .then(({ pack: loaded, draft: saved }) => {
        if (!active) return
        setPack(loaded)
        setDraft(current => ({ ...current, instructions: saved.instructions }))
      })
      .catch(caught => {
        if (active) setError(caught instanceof Error ? caught.message : 'The saved draft could not be loaded.')
      })

    return () => {
      active = false
    }
  }, [resumeAgentId])

  const agent = agents.find(entry => entry.id === savedId)
  const locked = agent !== undefined && agent.status !== 'draft' && agent.status !== 'onboarding'
  const policy = agentToolPolicyFor(draft.tools)
  const gate = agent ? evaluateCheckGate(agent) : null

  function patch(next: Partial<Draft>) {
    setDraft(current => ({ ...current, ...next }))
  }

  function buildCommand() {
    return agentSaveSchema.safeParse({
      action: 'save',
      ...(savedId ? { agentId: savedId } : { slug: draft.slug }),
      displayName: draft.displayName,
      department: draft.department,
      instructions: draft.instructions,
      toolAllowlist: draft.tools,
      modelTier: draft.modelTier,
      dailyTokenBudget: numberOrNull(draft.tokenBudget),
      dailyCostBudgetUsd: numberOrNull(draft.costBudget)
    })
  }

  async function save() {
    const command = buildCommand()

    if (!command.success) {
      setError(command.error.issues[0]?.message ?? 'Check the fields and try again.')

      return false
    }

    setBusy('save')
    setError(null)

    try {
      const saved = await sendOnboardingCommand({
        ...command.data,
        ...(agent ? { expectedStatus: agent.status as 'draft' | 'onboarding' } : {})
      })

      setSavedId(saved.id)
      setPack(null)
      onChanged()

      return true
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The draft could not be saved.')

      return false
    } finally {
      setBusy(null)
    }
  }

  async function next() {
    // Leaving the instructions step creates the draft; every later step saves its edits.
    if (step >= 1 && !locked) {
      if (!(await save())) return
    }

    setError(null)
    setStep(current => Math.min(current + 1, steps.length - 1))
  }

  async function generatePack() {
    if (!savedId) return
    setBusy('pack')
    setError(null)

    try {
      const result = await requestPack(savedId)

      setPack(result.pack)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The pack could not be generated.')
    } finally {
      setBusy(null)
    }
  }

  async function command(action: 'submit' | 'activate') {
    if (!savedId || !agent) return
    setBusy(action)
    setError(null)

    try {
      await sendOnboardingCommand(
        action === 'submit'
          ? { action, agentId: savedId, expectedStatus: 'draft' }
          : { action, agentId: savedId, expectedStatus: 'onboarding' }
      )
      onChanged()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The change could not be saved.')
    } finally {
      setBusy(null)
    }
  }

  async function copyPack() {
    if (!pack) return

    try {
      await navigator.clipboard.writeText(pack.text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Copying is blocked in this browser. Use Download instead.')
    }
  }

  function downloadPack() {
    if (!pack) return
    const url = URL.createObjectURL(new Blob([pack.text], { type: 'text/x-shellscript' }))
    const link = document.createElement('a')

    link.href = url
    link.download = pack.filename
    link.click()
    URL.revokeObjectURL(url)
  }

  const check = agent?.checkResult ?? null

  return (
    <section className='aos-card aos-wizard' aria-label='Onboard an agent'>
      <header className='aos-card-head'>
        <div>
          <span className='aos-eyebrow'>ONBOARDING</span>
          <h2>{agent ? agent.displayName : 'New agent'}</h2>
        </div>
        <Button type='button' size='xs' variant='ghost' onClick={onClose}>
          <X aria-hidden='true' />
          Close
        </Button>
      </header>

      <ol className='aos-wizard-steps' aria-label='Steps'>
        {steps.map((label, index) => (
          <li key={label} data-state={index === step ? 'current' : index < step ? 'done' : 'todo'}>
            <button
              type='button'
              disabled={index > step && !savedId}
              aria-current={index === step ? 'step' : undefined}
              onClick={() => setStep(index)}
            >
              <span>{index + 1}</span> {label}
            </button>
          </li>
        ))}
      </ol>

      {error && (
        <p className='aos-roster-error' role='alert'>
          {error}
        </p>
      )}

      {locked && (
        <p className='aos-wizard-note'>
          This agent is {agent?.status}. Only a draft or an agent in onboarding can be edited here.
        </p>
      )}

      <fieldset className='aos-wizard-body' disabled={locked || busy !== null}>
        {step === 0 && (
          <div className='aos-wizard-fields'>
            <div className='aos-wizard-field'>
              <Label htmlFor='aos-agent-name'>Role name</Label>
              <Input
                id='aos-agent-name'
                value={draft.displayName}
                maxLength={80}
                placeholder='Research Desk'
                onChange={event =>
                  patch({
                    displayName: event.target.value,
                    ...(slugEdited || savedId ? {} : { slug: slugFromName(event.target.value) })
                  })
                }
              />
            </div>
            <div className='aos-wizard-field'>
              <Label htmlFor='aos-agent-slug'>Slug (profile mc-{draft.slug || '...'})</Label>
              <Input
                id='aos-agent-slug'
                value={draft.slug}
                maxLength={40}
                disabled={savedId !== null}
                placeholder='research-desk'
                onChange={event => {
                  setSlugEdited(true)
                  patch({ slug: event.target.value.toLowerCase() })
                }}
              />
            </div>
            <div className='aos-wizard-field'>
              <Label htmlFor='aos-agent-dept'>Department</Label>
              <Input
                id='aos-agent-dept'
                value={draft.department}
                maxLength={80}
                placeholder='Research'
                onChange={event => patch({ department: event.target.value })}
              />
            </div>
          </div>
        )}

        {step === 1 && (
          <div className='aos-wizard-fields'>
            <div className='aos-wizard-field'>
              <Label htmlFor='aos-agent-instructions'>Instructions (SOUL.md)</Label>
              <Textarea
                id='aos-agent-instructions'
                value={draft.instructions}
                rows={10}
                maxLength={8000}
                placeholder='Describe the role, what evidence it relies on, and when it escalates.'
                onChange={event => patch({ instructions: event.target.value })}
              />
              <p className='aos-wizard-note'>
                {draft.instructions.trim().length} of 8000 characters. The line &quot;This identity file grants no write
                tools or external access.&quot; is added automatically.
              </p>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className='aos-wizard-fields'>
            <p className='aos-wizard-note'>
              Only the ten approved tools can be chosen. None selected means inference only. Policy:{' '}
              <strong>{policy}</strong>.
            </p>
            <ul className='aos-wizard-tools'>
              {approvedTools.map(tool => (
                <li key={tool.id}>
                  <label>
                    <input
                      type='checkbox'
                      checked={draft.tools.includes(tool.id)}
                      onChange={event =>
                        patch({
                          tools: event.target.checked
                            ? [...draft.tools, tool.id]
                            : draft.tools.filter(id => id !== tool.id)
                        })
                      }
                    />
                    <span className='aos-roster-mono'>{tool.id}</span>
                    <span className='aos-wizard-tag' data-access={tool.access === 'read' ? 'read' : 'write'}>
                      {tool.access}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        )}

        {step === 3 && (
          <div className='aos-wizard-fields'>
            <div className='aos-wizard-field' role='radiogroup' aria-label='Model tier'>
              <span className='aos-wizard-label'>Model tier</span>
              {(['fast', 'reasoning'] as const).map(tier => (
                <label key={tier} className='aos-wizard-radio'>
                  <input
                    type='radio'
                    name='aos-agent-tier'
                    checked={draft.modelTier === tier}
                    onChange={() => patch({ modelTier: tier })}
                  />
                  {tier === 'fast'
                    ? 'Fast and cheap: gathering, triage, reviews'
                    : 'High reasoning: planning, proposals'}
                </label>
              ))}
            </div>
            <div className='aos-wizard-field'>
              <Label htmlFor='aos-agent-tokens'>Daily token budget (optional)</Label>
              <Input
                id='aos-agent-tokens'
                inputMode='numeric'
                value={draft.tokenBudget}
                placeholder='No limit'
                onChange={event => patch({ tokenBudget: event.target.value.replace(/[^0-9]/g, '') })}
              />
            </div>
            <div className='aos-wizard-field'>
              <Label htmlFor='aos-agent-cost'>Daily cost budget in USD (optional)</Label>
              <Input
                id='aos-agent-cost'
                inputMode='decimal'
                value={draft.costBudget}
                placeholder='No limit'
                onChange={event => patch({ costBudget: event.target.value.replace(/[^0-9.]/g, '') })}
              />
            </div>
          </div>
        )}

        {step === 4 && (
          <div className='aos-wizard-fields'>
            <dl className='aos-wizard-summary'>
              <dt>Profile</dt>
              <dd className='aos-roster-mono'>mc-{draft.slug}</dd>
              <dt>Department</dt>
              <dd>{draft.department}</dd>
              <dt>Tools</dt>
              <dd>{draft.tools.length ? draft.tools.join(', ') : 'None (inference only)'}</dd>
              <dt>Model tier</dt>
              <dd>{draft.modelTier}</dd>
              <dt>Status</dt>
              <dd>{agent?.status ?? 'not saved'}</dd>
            </dl>

            <p className='aos-wizard-note'>
              Provisioning is a script you read and run on the Hermes host. Mission Control never reaches it and the
              pack holds no secrets: the profile key is generated on the host.
            </p>

            <div className='aos-wizard-actions'>
              <Button
                type='button'
                size='sm'
                variant='outline'
                disabled={!savedId || locked}
                onClick={() => void generatePack()}
              >
                {pack ? 'Regenerate pack' : 'Generate provisioning pack'}
              </Button>
              {agent?.status === 'draft' && (
                <Button type='button' size='sm' disabled={!pack} onClick={() => void command('submit')}>
                  Start onboarding
                </Button>
              )}
            </div>

            {pack && (
              <div className='aos-wizard-pack'>
                <div className='aos-wizard-actions'>
                  <Button type='button' size='xs' variant='outline' onClick={() => void copyPack()}>
                    {copied ? <Check aria-hidden='true' /> : <ClipboardCopy aria-hidden='true' />}
                    {copied ? 'Copied' : 'Copy'}
                  </Button>
                  <Button type='button' size='xs' variant='outline' onClick={downloadPack}>
                    <Download aria-hidden='true' />
                    Download {pack.filename}
                  </Button>
                </div>
                <ol className='aos-wizard-pack-sections'>
                  {pack.sections.map(section => (
                    <li key={section}>{section}</li>
                  ))}
                </ol>
                <pre className='aos-wizard-pre' tabIndex={0}>
                  {pack.text}
                </pre>
              </div>
            )}

            {agent && (agent.status === 'onboarding' || agent.status === 'active') && (
              <div className='aos-wizard-check'>
                <h3>Check gate</h3>
                <p className='aos-wizard-note'>
                  Run{' '}
                  <span className='aos-roster-mono'>
                    node integrations/hermes/mission-control/worker.mjs --check --report
                  </span>{' '}
                  on the Hermes host, then refresh. Activation needs a passing check from the last 24 hours for this
                  configuration.
                </p>
                <ul className='aos-wizard-checks'>
                  {checkRow('Profile reachable', check?.reachable)}
                  {checkRow('Toolsets readable', check?.toolsetsOk)}
                  {checkRow('Tool policy respected', check?.toolPolicyOk)}
                  {checkRow('Tools match the list', check?.allowlistMatches)}
                </ul>
                {check?.model && <p className='aos-wizard-note'>Model reported: {check.model}</p>}
                <p className='aos-wizard-note'>{gate?.reason}</p>
                <div className='aos-wizard-actions'>
                  <Button type='button' size='xs' variant='outline' onClick={onChanged}>
                    <RefreshCw aria-hidden='true' />
                    Refresh check
                  </Button>
                  {agent.status === 'onboarding' && (
                    <Button type='button' size='sm' disabled={!gate?.open} onClick={() => void command('activate')}>
                      Activate agent
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </fieldset>

      <footer className='aos-wizard-footer'>
        <Button type='button' size='sm' variant='ghost' disabled={step === 0} onClick={() => setStep(step - 1)}>
          Back
        </Button>
        {step < steps.length - 1 && (
          <Button type='button' size='sm' disabled={busy !== null || locked} onClick={() => void next()}>
            {step >= 1 ? 'Save draft and continue' : 'Continue'}
          </Button>
        )}
      </footer>
    </section>
  )
}
