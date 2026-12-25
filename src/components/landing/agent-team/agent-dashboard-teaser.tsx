'use client'

import Link from 'next/link'

import {
  ArrowRight,
  Bot,
  CalendarCheck,
  Megaphone,
  MessageCircle,
  PenLine,
  Play,
  Receipt,
  ShieldCheck,
  UserCheck,
  Workflow
} from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import { countRoles, type AgentRun } from '@/lib/agent-run'

const DEPT_STYLE: Record<string, { bg: string; color: string }> = {
  sales: { bg: '#d0ee7e', color: '#252523' },
  operations: { bg: '#252523', color: '#d0ee7e' },
  finance: { bg: '#fde2d8', color: '#a3341c' },
  marketing: { bg: '#fde7bd', color: '#7a4d06' },
  'customer-care': { bg: '#e4f3e5', color: '#2c6b39' }
}

function DeptGlyph({ slug }: { slug: string }) {
  switch (slug) {
    case 'operations':
      return <CalendarCheck className="h-4 w-4" aria-hidden="true" />
    case 'finance':
      return <Receipt className="h-4 w-4" aria-hidden="true" />
    case 'marketing':
      return <Megaphone className="h-4 w-4" aria-hidden="true" />
    case 'customer-care':
      return <MessageCircle className="h-4 w-4" aria-hidden="true" />
    default:
      return <PenLine className="h-4 w-4" aria-hidden="true" />
  }
}

export function AgentDashboardTeaser({ runs }: { runs: AgentRun[] }) {
  const { ai, automation } = countRoles(runs)
  const totalBuilt = ai + automation
  const reduced = useReducedMotion()

  const deptList = runs.map(run => run.department)

  const deptNames =
    deptList.length > 2
      ? `${deptList.slice(0, -1).join(', ')}, and ${deptList[deptList.length - 1]}`
      : deptList.join(' & ')

  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.25 }}
      transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}
      className="mx-auto w-full max-w-5xl rounded-[28px] border border-[#e5e2d9] bg-[#f1f0eb] p-5 text-[#252523] shadow-[0_18px_48px_-30px_rgba(37,37,35,0.28)] sm:p-7"
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.9fr)] lg:items-center">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#252523] px-3 py-1 text-xs font-medium text-[#d0ee7e]">
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Brightfold Solar
            </span>
            <span className="inline-flex items-center rounded-full bg-white px-3 py-1 text-xs font-medium text-[#66645e] shadow-[0_0_0_1px_#e9e7e1]">
              Sample data
            </span>
            <span className="inline-flex items-center rounded-full bg-[#e4f3e5] px-3 py-1 text-xs font-medium text-[#2c6b39]">
              All {runs.length} departments built
            </span>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium tracking-[0.12em] text-[#66645e] uppercase">
              Multi-AI Agentic Workflow System
            </p>
            <h3 className="text-[clamp(1.5rem,3vw,2.2rem)] leading-[1.12] font-medium tracking-[-0.03em] text-[#252523]">
              A one-person company dashboard with {totalBuilt} working roles
            </h3>
            <p className="max-w-[54ch] text-[0.96rem] leading-relaxed text-[#66645e]">
              Explore how {ai} AI agents and {automation} plain automations handle {deptNames} step by step,
              with every quote, job plan, invoice, post, and reply pausing for your approval. Built by an AI
              Automation Specialist as a sample setup.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5 pt-1">
            <Link
              href="/agent-demo"
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-[#252523] px-5 text-sm font-medium text-white transition-colors hover:bg-[#3d3c39] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#252523]"
            >
              Open full dashboard
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="/agent-demo#task:sales-dana"
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-[#d0ee7e] px-5 text-sm font-medium text-[#252523] transition-colors hover:bg-[#c5e669] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#252523]"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              Watch Dana&apos;s quote get fixed
            </Link>
          </div>
        </div>

        <div className="rounded-[22px] bg-white p-4 shadow-[0_1px_2px_rgba(37,37,35,0.06)] sm:p-5">
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-2xl bg-[#f7f6f2] p-3">
              <div className="flex items-center gap-1.5 text-xs text-[#66645e]">
                <Workflow className="h-3.5 w-3.5 text-[#93a955]" aria-hidden="true" />
                Roles
              </div>
              <b className="mt-1 block text-2xl font-medium tracking-[-0.03em] text-[#252523]">
                {totalBuilt}
              </b>
            </div>
            <div className="rounded-2xl bg-[#f7fce8] p-3">
              <div className="flex items-center gap-1.5 text-xs text-[#4a4f36]">
                <Bot className="h-3.5 w-3.5 text-[#252523]" aria-hidden="true" />
                AI agents
              </div>
              <b className="mt-1 block text-2xl font-medium tracking-[-0.03em] text-[#252523]">
                {ai}
              </b>
            </div>
            <div className="rounded-2xl bg-[#f7f6f2] p-3">
              <div className="flex items-center gap-1.5 text-xs text-[#66645e]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#2c6b39]" aria-hidden="true" />
                Automations
              </div>
              <b className="mt-1 block text-2xl font-medium tracking-[-0.03em] text-[#252523]">
                {automation}
              </b>
            </div>
          </div>

          <div className="mt-4 space-y-2 border-t border-[#e9e7e1] pt-3.5">
            {runs.map(run => {
              const roleCount = countRoles([run])
              const style = DEPT_STYLE[run.slug] ?? DEPT_STYLE.sales

              return (
                <div
                  key={run.slug}
                  className="flex items-center gap-3 rounded-2xl bg-[#faf9f6] px-3 py-2"
                >
                  <span
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full"
                    style={{ background: style.bg, color: style.color }}
                  >
                    <DeptGlyph slug={run.slug} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <b className="block truncate text-sm font-medium text-[#252523]">
                      {run.department}
                    </b>
                    <span className="block truncate text-xs text-[#66645e]">{run.title}</span>
                  </div>
                  <span className="shrink-0 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#66645e] shadow-[0_0_0_1px_#e9e7e1]">
                    {roleCount.ai + roleCount.automation} roles
                  </span>
                </div>
              )
            })}
          </div>

          <div className="mt-3.5 flex items-center justify-between gap-2 text-xs text-[#66645e]">
            <span>{runs.length} departments built</span>
            <span>{totalBuilt} of 20 roles</span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#e9e7e1]">
            <div
              className="h-full rounded-full bg-[#93a955]"
              style={{ width: `${Math.min(100, Math.round((totalBuilt / 20) * 100))}%` }}
            />
          </div>
          <p className="mt-1.5 text-[11px] text-[#66645e]">
            Full sample company: {ai} AI agents and {automation} automations across {runs.length} departments.
          </p>
        </div>
      </div>
    </motion.div>
  )
}
