'use client'

import { useEffect, useState } from 'react'

import { ArrowRight, CreditCard, Package } from 'lucide-react'

import { parseSuite, remainingMinor, type SuiteProject } from '@/lib/mission-control/suite'
import {
  DEFAULT_USD_RATE,
  formatMoney,
  parseRate,
  parseSubscriptions,
  summarize,
  type SubscriptionSummary
} from '@/lib/mission-control/subscriptions'
import type { View } from '@/lib/mission-control/views'
import { getSupabase } from '@/lib/supabase'

import './money-strip.css'

async function read(path: string): Promise<Record<string, unknown> | null> {
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

  if (!token) return null

  try {
    const response = await fetch(path, { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })

    return response.ok ? ((await response.json()) as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** One card on Overview for what the business spends and builds: subscriptions and the Product Suite. */
export function MoneyStrip({ onNavigate }: { onNavigate: (view: View) => void }) {
  const [subs, setSubs] = useState<SubscriptionSummary | null>(null)
  const [projects, setProjects] = useState<SuiteProject[] | null>(null)
  const [usdRate, setUsdRate] = useState<number>(DEFAULT_USD_RATE)

  useEffect(() => {
    let live = true

    void Promise.all([read('/api/mission-control/subscriptions'), read('/api/mission-control/suite')]).then(
      ([subData, suiteData]) => {
        if (!live) return
        const rate = parseRate(subData?.usdRate)

        setUsdRate(rate)
        if (subData?.available) setSubs(summarize(parseSubscriptions(subData.items), rate))
        if (suiteData?.available) setProjects(parseSuite(suiteData.projects))
      }
    )

    return () => {
      live = false
    }
  }, [])

  if (!subs && !projects) return null

  const nextRenewal = subs?.renewingSoon[0]
  const building = projects?.filter(project => !['live', 'paused'].includes(project.stage)).length ?? 0
  const liveCount = projects?.filter(project => project.stage === 'live').length ?? 0
  const hasUsdProject = projects?.some(project => project.currency === 'USD') ?? false

  const budgetLeft =
    projects?.reduce((total, project) => {
      const left = remainingMinor(project)

      return total + (project.currency === 'USD' ? Math.round(left * usdRate) : left)
    }, 0) ?? 0

  return (
    <section className='mc-money aos-card' aria-label='Spending and products'>
      {subs ? (
        <button type='button' className='mc-money-block' onClick={() => onNavigate('subscriptions')}>
          <span className='mc-money-label'>
            <CreditCard size={14} aria-hidden='true' /> Subscriptions
          </span>
          <strong>{formatMoney(subs.monthlyPesoMinor)} a month</strong>
          <span className='mc-money-meta'>
            {subs.overlaps.length > 0
              ? `${subs.overlaps.length} ${subs.overlaps.length === 1 ? 'overlap' : 'overlaps'} to check`
              : 'No overlaps'}
            {nextRenewal
              ? ` · ${nextRenewal.name} renews ${nextRenewal.inDays === 0 ? 'today' : `in ${nextRenewal.inDays} days`}`
              : ''}
          </span>
          <ArrowRight className='mc-money-go' size={14} aria-hidden='true' />
        </button>
      ) : null}
      {projects ? (
        <button type='button' className='mc-money-block' onClick={() => onNavigate('suite')}>
          <span className='mc-money-label'>
            <Package size={14} aria-hidden='true' /> Product Suite
          </span>
          <strong>{projects.length === 0 ? 'No products yet' : `${building} in progress · ${liveCount} live`}</strong>
          <span className='mc-money-meta'>
            {projects.length === 0
              ? 'Add your first product idea'
              : `${formatMoney(budgetLeft)} budget left${hasUsdProject ? ` (at ₱${usdRate}/$)` : ''}`}
          </span>
          <ArrowRight className='mc-money-go' size={14} aria-hidden='true' />
        </button>
      ) : null}
    </section>
  )
}
