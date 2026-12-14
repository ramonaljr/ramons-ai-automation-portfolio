import { z } from 'zod'

import { HUB_PROMPT_MAX } from './engine'

/**
 * Digital Product Suite: build a product, find buyers, launch. Each project has a spend cap that the
 * database enforces when spend is logged. The three steps hand Hermes a draft-only brief, and anything
 * that sends, posts or spends has to come back as an approval before it goes anywhere.
 */

export const SUITE_STAGES = ['build', 'buyers', 'launch', 'live', 'paused'] as const
export const SUITE_STEPS = ['build', 'buyers', 'launch'] as const
export const SUITE_CURRENCIES = ['PHP', 'USD'] as const

export type SuiteStage = (typeof SUITE_STAGES)[number]
export type SuiteStep = (typeof SUITE_STEPS)[number]
export type SuiteCurrency = (typeof SUITE_CURRENCIES)[number]

export const STAGE_LABELS: Record<SuiteStage, string> = {
  build: 'Building',
  buyers: 'Finding buyers',
  launch: 'Launching',
  live: 'Live',
  paused: 'Paused'
}

export const STEP_LABELS: Record<SuiteStep, { title: string; button: string; asks: string }> = {
  build: {
    title: 'Build it',
    button: 'Draft the build plan',
    asks: 'Draft the product outline, what goes in version one, and the sales page copy.'
  },
  buyers: {
    title: 'Find buyers',
    button: 'Draft the buyer plan',
    asks: 'Describe the best buyers, where they gather, and draft three short outreach messages for me to review.'
  },
  launch: {
    title: 'Launch',
    button: 'Draft the launch plan',
    asks: 'Draft a seven-day launch plan with each post or email written out for me to review.'
  }
}

export type SuiteSpend = { id: string; amountMinor: number; note: string | null; spentOn: string }

export type SuiteProject = {
  id: string
  name: string
  offer: string
  audience: string | null
  priceMinor: number
  currency: SuiteCurrency
  stage: SuiteStage
  spendCapMinor: number
  spentMinor: number
  spend: SuiteSpend[]
  updatedAt: string | null
}

const plainText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine(value => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value), 'Invalid characters')

const money = z.number().min(0).max(10_000_000)

export const suiteProjectInputSchema = z
  .object({
    id: z.uuid().optional(),
    name: plainText(80).pipe(z.string().min(1)),
    offer: plainText(600).pipe(z.string().min(1)),
    audience: plainText(300).nullable().optional(),
    price: money,
    currency: z.enum(SUITE_CURRENCIES),
    stage: z.enum(SUITE_STAGES),
    spendCap: money
  })
  .strict()

export const suiteCommandSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), project: suiteProjectInputSchema }).strict(),
  z.object({ action: z.literal('delete'), id: z.uuid() }).strict(),
  z
    .object({
      action: z.literal('spend'),
      projectId: z.uuid(),
      amount: z.number().min(0.01).max(10_000_000),
      note: plainText(120).nullable().optional()
    })
    .strict(),
  z
    .object({
      action: z.literal('spend_update'),
      id: z.uuid(),
      amountMinor: z.number().int().min(1).max(1_000_000_000),
      note: plainText(120).nullable().optional(),
      spentOn: z.iso.date().nullable().optional()
    })
    .strict(),
  z.object({ action: z.literal('spend_delete'), id: z.uuid() }).strict(),
  z.object({ action: z.literal('step'), projectId: z.uuid(), step: z.enum(SUITE_STEPS) }).strict()
])

export type SuiteProjectInput = z.infer<typeof suiteProjectInputSchema>

export function toMinor(amount: number): number {
  return Math.round(amount * 100)
}

export function toStoredProject(input: SuiteProjectInput) {
  return {
    id: input.id ?? null,
    name: input.name,
    offer: input.offer,
    audience: input.audience ? input.audience : null,
    priceMinor: toMinor(input.price),
    currency: input.currency,
    stage: input.stage,
    spendCapMinor: toMinor(input.spendCap)
  }
}

function count(value: unknown): number {
  const n = Number(value)

  return Number.isSafeInteger(n) && n >= 0 ? n : 0
}

function stage(value: unknown): SuiteStage {
  return typeof value === 'string' && (SUITE_STAGES as readonly string[]).includes(value)
    ? (value as SuiteStage)
    : 'build'
}

export function parseSuite(value: unknown): SuiteProject[] {
  if (!Array.isArray(value)) return []

  return value.flatMap(raw => {
    if (!raw || typeof raw !== 'object') return []
    const row = raw as Record<string, unknown>

    if (typeof row.id !== 'string' || typeof row.name !== 'string' || typeof row.offer !== 'string') return []
    const spend = Array.isArray(row.spend) ? row.spend : []

    return [
      {
        id: row.id,
        name: row.name.slice(0, 80),
        offer: row.offer.slice(0, 600),
        audience: typeof row.audience === 'string' && row.audience ? row.audience.slice(0, 300) : null,
        priceMinor: count(row.priceMinor),
        currency: row.currency === 'USD' ? 'USD' : 'PHP',
        stage: stage(row.stage),
        spendCapMinor: count(row.spendCapMinor),
        spentMinor: count(row.spentMinor),
        updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : null,
        spend: spend.flatMap(item => {
          if (!item || typeof item !== 'object') return []
          const s = item as Record<string, unknown>

          if (typeof s.id !== 'string' || typeof s.spentOn !== 'string') return []

          return [
            {
              id: s.id,
              amountMinor: count(s.amountMinor),
              note: typeof s.note === 'string' && s.note ? s.note.slice(0, 120) : null,
              spentOn: s.spentOn
            }
          ]
        })
      }
    ]
  })
}

export function remainingMinor(project: Pick<SuiteProject, 'spendCapMinor' | 'spentMinor'>): number {
  return Math.max(0, project.spendCapMinor - project.spentMinor)
}

/** Whether a new spend of this size still fits under the project's cap. */
export function fitsCap(project: Pick<SuiteProject, 'spendCapMinor' | 'spentMinor'>, amountMinor: number): boolean {
  return amountMinor > 0 && project.spentMinor + amountMinor <= project.spendCapMinor
}

/** Why a step can't start, or null when it can. */
export function stepBlock(project: Pick<SuiteProject, 'stage'>): string | null {
  if (project.stage === 'paused') return 'This project is paused. Change its stage to start a step.'

  return null
}

function clip(value: string, max: number): string {
  const flat = value.replace(/\s+/g, ' ').trim()

  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

function formatAmount(minor: number, currency: SuiteCurrency): string {
  return `${currency === 'USD' ? 'US$' : '₱'}${(minor / 100).toLocaleString('en-PH', { maximumFractionDigits: 2 })}`
}

/** The draft-only brief Hermes gets for one step. Built on the server from the stored project. */
export function stepPrompt(project: SuiteProject, step: SuiteStep): string {
  const left = remainingMinor(project)

  const lines = [
    `Digital Product Suite · ${STEP_LABELS[step].title} · ${clip(project.name, 80)}`,
    'Draft only. Do not send, post, publish, buy or contact anyone.',
    'Anything that would send, post, publish or spend must be proposed as an approval for me first.',
    `Product: ${clip(project.offer, 600)}`,
    project.audience ? `Who it is for: ${clip(project.audience, 300)}` : '',
    project.priceMinor > 0 ? `Price: ${formatAmount(project.priceMinor, project.currency)}` : 'Price: not set yet',
    left > 0
      ? `Budget left for paid steps: ${formatAmount(left, project.currency)}. Keep every paid step inside it.`
      : 'Budget left for paid steps: none. Plan free steps only.',
    STEP_LABELS[step].asks
  ]

  return lines.filter(Boolean).join('\n').slice(0, HUB_PROMPT_MAX)
}
