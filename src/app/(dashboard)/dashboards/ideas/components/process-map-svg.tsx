'use client'

import type { MapStep } from '@/lib/ideas/types'

export function ProcessMapSvg({ steps }: { steps: MapStep[] }) {
  if (!steps.length) return null

  const lanes = Array.from(new Set(steps.map((s) => s.lane || 'Team')))
  const colWidth = 175
  const rowHeight = 84
  const padX = 120
  const padY = 28
  const width = padX + steps.length * colWidth + 24
  const height = padY * 2 + lanes.length * rowHeight

  return (
    <div style={{ overflowX: 'auto' }}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role='img'
        aria-label='Current workflow process map'
        style={{ maxWidth: '100%', height: 'auto', display: 'block' }}
      >
        {lanes.map((lane, laneIdx) => {
          const y = padY + laneIdx * rowHeight

          return (
            <g key={lane}>
              <line
                x1={0}
                y1={y + rowHeight / 2}
                x2={width}
                y2={y + rowHeight / 2}
                stroke='currentColor'
                strokeOpacity={0.12}
                strokeDasharray='4 4'
              />
              <text
                x={10}
                y={y + rowHeight / 2 + 4}
                fontSize={12}
                fontWeight={600}
                fill='currentColor'
                opacity={0.78}
              >
                {lane.slice(0, 16)}
              </text>
            </g>
          )
        })}

        {steps.map((step, idx) => {
          const laneIdx = Math.max(0, lanes.indexOf(step.lane || 'Team'))
          const x = padX + idx * colWidth
          const y = padY + laneIdx * rowHeight + 12
          const next = steps[idx + 1]
          const nextLaneIdx = next ? Math.max(0, lanes.indexOf(next.lane || 'Team')) : laneIdx
          const nextX = padX + (idx + 1) * colWidth
          const nextY = padY + nextLaneIdx * rowHeight + 40

          return (
            <g key={step.id || idx}>
              {next ? (
                <path
                  d={`M ${x + 150} ${y + 28} L ${nextX} ${nextY}`}
                  fill='none'
                  stroke='currentColor'
                  strokeOpacity={0.35}
                  strokeWidth={1.6}
                />
              ) : null}
              <rect
                x={x}
                y={y}
                width={150}
                height={56}
                rx={10}
                fill={step.pain ? 'rgba(175, 54, 34, 0.14)' : 'rgba(128, 128, 128, 0.08)'}
                stroke={step.pain ? '#af3622' : 'currentColor'}
                strokeOpacity={step.pain ? 0.9 : 0.25}
                strokeWidth={step.pain ? 1.8 : 1}
              />
              <text x={x + 10} y={y + 22} fontSize={12} fontWeight={600} fill='currentColor'>
                {String(step.label ?? '').slice(0, 20)}
              </text>
              <text x={x + 10} y={y + 41} fontSize={11} fill='currentColor' opacity={0.72}>
                {step.tool ? `${step.tool.slice(0, 12)} · ` : ''}
                {step.minutes ?? 0}m{step.wait_minutes ? ` (+${step.wait_minutes}m)` : ''}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
