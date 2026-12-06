'use client'

import { autoName, fmtNum, workflowChartPoints } from '@/lib/ideas/pure'
import type { AutomationDesign, OutcomeImpactItem } from '@/lib/ideas/types'

export function OutcomeChartSvg({
  designs,
  impact,
  selectedIds
}: {
  designs: AutomationDesign[]
  impact: OutcomeImpactItem[]
  selectedIds: string[]
}) {
  const { rows } = workflowChartPoints(impact)

  if (!rows.length) return null

  const width = 560
  const height = 240
  const pad = 42
  const maxHrs = Math.max(1, ...rows.map((p) => p.hrs))
  const maxNet = Math.max(100, ...rows.map((p) => p.usd))
  const selSet = new Set(selectedIds.map(String))

  return (
    <div style={{ overflowX: 'auto' }}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role='img'
        aria-label='Net monthly value versus implementation hours'
        style={{ maxWidth: '100%', height: 'auto', display: 'block' }}
      >
        <line x1={pad} y1={pad} x2={pad} y2={height - pad} stroke='currentColor' strokeOpacity={0.28} />
        <line
          x1={pad}
          y1={height - pad}
          x2={width - 18}
          y2={height - pad}
          stroke='currentColor'
          strokeOpacity={0.28}
        />
        <text x={pad} y={20} fontSize={11} fill='currentColor' opacity={0.7}>
          Net value / mo (high: ${fmtNum(maxNet)})
        </text>
        <text x={width - 130} y={height - 10} fontSize={11} fill='currentColor' opacity={0.7}>
          Build hours (max {Math.round(maxHrs)}h)
        </text>

        {rows.map((pt) => {
          const cx = pad + (pt.hrs / maxHrs) * (width - pad - 44)
          const cy = height - pad - (pt.usd / maxNet) * (height - pad * 2)
          const selected = selSet.has(pt.id)
          const design = designs.find((d) => String(d.id) === pt.id)
          const label = autoName(design, pt.id)

          return (
            <g key={pt.id}>
              <circle
                cx={cx}
                cy={cy}
                r={selected ? 8 : 6}
                fill={selected ? '#af3622' : 'currentColor'}
                fillOpacity={selected ? 0.92 : 0.45}
              />
              <text x={cx + 10} y={cy + 4} fontSize={11} fontWeight={selected ? 700 : 500} fill='currentColor'>
                {label.slice(0, 24)} (${fmtNum(pt.usd)}/mo)
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
