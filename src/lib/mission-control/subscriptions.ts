import { z } from 'zod'

/**
 * Subscriptions: every AI and app the owner pays for, added up per month, with overlap flags.
 * Money is kept in minor units (centavos or cents) so totals never drift. A USD price is turned into
 * pesos with the owner's own rate. Two active subscriptions that cover the same thing, such as two
 * cloud storage plans, are flagged as overlap.
 */

export const SUB_CURRENCIES = ['PHP', 'USD'] as const
export const SUB_CADENCES = ['monthly', 'yearly'] as const

export const SUB_COVERS = [
  'ai_assistant',
  'cloud_storage',
  'music',
  'video',
  'hosting',
  'domain',
  'vpn',
  'design',
  'productivity',
  'learning',
  'fan_club',
  'other'
] as const

export type SubCurrency = (typeof SUB_CURRENCIES)[number]
export type SubCadence = (typeof SUB_CADENCES)[number]
export type SubCover = (typeof SUB_COVERS)[number]

export const COVER_LABELS: Record<SubCover, string> = {
  ai_assistant: 'AI assistant',
  cloud_storage: 'Cloud storage',
  music: 'Music',
  video: 'Video',
  hosting: 'Hosting',
  domain: 'Domain',
  vpn: 'VPN',
  design: 'Design',
  productivity: 'Productivity',
  learning: 'Learning',
  fan_club: 'Fan club',
  other: 'Other'
}

export const DEFAULT_USD_RATE = 58

export type Subscription = {
  id: string
  name: string
  amountMinor: number
  currency: SubCurrency
  cadence: SubCadence
  covers: SubCover[]
  renewsOn: string | null
  note: string | null
  active: boolean
}

const dateText = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(value => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), 'Invalid date')

const plainText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine(value => !/[\u0000-\u001f\u007f]/.test(value), 'Invalid characters')

export const subscriptionInputSchema = z
  .object({
    id: z.uuid().optional(),
    name: plainText(80).pipe(z.string().min(1)),
    amount: z.number().min(0.01).max(10_000_000),
    currency: z.enum(SUB_CURRENCIES),
    cadence: z.enum(SUB_CADENCES),
    covers: z.array(z.enum(SUB_COVERS)).min(1).max(4),
    renewsOn: dateText.nullable().optional(),
    note: plainText(200).nullable().optional(),
    active: z.boolean().default(true)
  })
  .strict()

export const subscriptionCommandSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), item: subscriptionInputSchema }).strict(),
  z.object({ action: z.literal('delete'), id: z.uuid() }).strict(),
  z.object({ action: z.literal('rate'), usdRate: z.number().min(1).max(1000) }).strict()
])

export type SubscriptionInput = z.infer<typeof subscriptionInputSchema>

/** The row the database stores, in minor units, with the cover list deduplicated. */
export function toStoredSubscription(input: SubscriptionInput) {
  return {
    id: input.id ?? null,
    name: input.name,
    amountMinor: Math.round(input.amount * 100),
    currency: input.currency,
    cadence: input.cadence,
    covers: [...new Set(input.covers)],
    renewsOn: input.renewsOn ?? null,
    note: input.note ? input.note : null,
    active: input.active
  }
}

function isCover(value: unknown): value is SubCover {
  return typeof value === 'string' && (SUB_COVERS as readonly string[]).includes(value)
}

export function parseSubscriptions(value: unknown): Subscription[] {
  if (!Array.isArray(value)) return []

  return value.flatMap(raw => {
    if (!raw || typeof raw !== 'object') return []
    const row = raw as Record<string, unknown>
    const amount = Number(row.amountMinor)

    if (typeof row.id !== 'string' || typeof row.name !== 'string' || !Number.isSafeInteger(amount) || amount <= 0)
      return []
    if (row.currency !== 'PHP' && row.currency !== 'USD') return []
    if (row.cadence !== 'monthly' && row.cadence !== 'yearly') return []
    const covers = Array.isArray(row.covers) ? row.covers.filter(isCover) : []

    return [
      {
        id: row.id,
        name: row.name.slice(0, 80),
        amountMinor: amount,
        currency: row.currency,
        cadence: row.cadence,
        covers: covers.length ? covers : ['other'],
        renewsOn: typeof row.renewsOn === 'string' ? row.renewsOn : null,
        note: typeof row.note === 'string' && row.note ? row.note.slice(0, 200) : null,
        active: row.active !== false
      }
    ]
  })
}

export function parseRate(value: unknown): number {
  const rate = Number(value)

  return Number.isFinite(rate) && rate >= 1 && rate <= 1000 ? rate : DEFAULT_USD_RATE
}

/** What one subscription costs per month, in centavos. */
export function monthlyPesoMinor(sub: Subscription, usdRate: number): number {
  const perMonth = sub.cadence === 'yearly' ? sub.amountMinor / 12 : sub.amountMinor

  return Math.round(sub.currency === 'USD' ? perMonth * usdRate : perMonth)
}

export type Overlap = { cover: SubCover; names: string[]; monthlyPesoMinor: number }

/** Covers that two or more active subscriptions pay for. "Other" never counts as overlap. */
export function findOverlaps(subs: Subscription[], usdRate: number): Overlap[] {
  const groups = new Map<SubCover, Subscription[]>()

  for (const sub of subs) {
    if (!sub.active) continue

    for (const cover of sub.covers) {
      if (cover === 'other') continue
      groups.set(cover, [...(groups.get(cover) ?? []), sub])
    }
  }

  return [...groups.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([cover, list]) => ({
      cover,
      names: list.map(sub => sub.name),
      monthlyPesoMinor: list.reduce((sum, sub) => sum + monthlyPesoMinor(sub, usdRate), 0)
    }))
    .sort((a, b) => b.monthlyPesoMinor - a.monthlyPesoMinor)
}

/** Whole days from today in Manila, where Ramon is, to a YYYY-MM-DD date. */
function daysUntil(date: string, now: Date): number {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(now)

  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
}

export type RenewalNotice = { name: string; renewsOn: string; inDays: number }

export type SubscriptionSummary = {
  monthlyPesoMinor: number
  yearlyPesoMinor: number
  activeCount: number
  overlaps: Overlap[]
  renewingSoon: RenewalNotice[]
  overdueRenewals: RenewalNotice[]
  missingRenewalCount: number
}

/** Totals for the active subscriptions, overlap flags, missing/overdue renewals and renewals due in the next 30 days. */
export function summarize(subs: Subscription[], usdRate: number, now = new Date()): SubscriptionSummary {
  const active = subs.filter(sub => sub.active)
  const monthly = active.reduce((sum, sub) => sum + monthlyPesoMinor(sub, usdRate), 0)
  const missingRenewalCount = active.filter(sub => !sub.renewsOn).length

  const withDays = active
    .filter(sub => sub.renewsOn)
    .map(sub => ({ name: sub.name, renewsOn: sub.renewsOn as string, inDays: daysUntil(sub.renewsOn as string, now) }))

  const renewingSoon = withDays.filter(item => item.inDays >= 0 && item.inDays <= 30).sort((a, b) => a.inDays - b.inDays)
  const overdueRenewals = withDays.filter(item => item.inDays < 0).sort((a, b) => a.inDays - b.inDays)

  return {
    monthlyPesoMinor: monthly,
    yearlyPesoMinor: monthly * 12,
    activeCount: active.length,
    overlaps: findOverlaps(subs, usdRate),
    renewingSoon,
    overdueRenewals,
    missingRenewalCount
  }
}

export function formatMoney(minor: number, currency: SubCurrency = 'PHP'): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency,
    minimumFractionDigits: minor % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2
  }).format(minor / 100)
}
