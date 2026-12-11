'use client'

import { useId } from 'react'

export type RadarCollectiveNode = {
  id: string
  name: string
  status: 'active' | 'idle' | 'dormant'
}

const statusColorMap: Record<RadarCollectiveNode['status'], string> = {
  active: 'var(--mc-ok)',
  idle: 'var(--mc-warn)',
  dormant: 'var(--mc-muted)'
}

export function AgentRadar({
  collectives,
  activeCount,
  onlineCount,
  totalCount
}: {
  collectives: RadarCollectiveNode[]
  activeCount?: number
  onlineCount?: number
  totalCount?: number
}) {
  const sweepId = useId()
  const glowId = useId()
  const cx = 110
  const cy = 110
  const rings = [28, 54, 80, 98]
  const total = totalCount ?? collectives.length
  const active = activeCount ?? collectives.filter(c => c.status === 'active').length
  const online = onlineCount ?? collectives.filter(c => c.status === 'active' || c.status === 'idle').length

  // Place collective nodes deterministically on the outer/middle rings
  const nodes = collectives.map((c, idx) => {
    const angle = (idx / Math.max(1, collectives.length)) * Math.PI * 2 - Math.PI / 2
    const ringRadius = c.status === 'active' ? 54 : c.status === 'idle' ? 80 : 94
    const x = cx + ringRadius * Math.cos(angle)
    const y = cy + ringRadius * Math.sin(angle)

    return { ...c, x, y, color: statusColorMap[c.status] }
  })

  return (
    <div className='aos-radar-wrap'>
      <svg
        viewBox='0 0 220 220'
        className='aos-radar-svg'
        role='img'
        aria-label={`Agent collective radar: ${active} of ${total} active`}
      >
        <defs>
          <linearGradient id={sweepId} x1='0%' y1='0%' x2='100%' y2='100%'>
            <stop offset='0%' stopColor='var(--mc-ok)' stopOpacity='0.34' />
            <stop offset='100%' stopColor='var(--mc-ok)' stopOpacity='0' />
          </linearGradient>
          <radialGradient id={glowId} cx='50%' cy='50%' r='50%'>
            <stop offset='0%' stopColor='var(--mc-ok)' stopOpacity='0.18' />
            <stop offset='100%' stopColor='var(--mc-ok)' stopOpacity='0' />
          </radialGradient>
        </defs>

        <circle cx={cx} cy={cy} r={98} fill={`url(#${glowId})`} />

        {/* Crosshair axes */}
        <line x1={cx - 98} y1={cy} x2={cx + 98} y2={cy} stroke='var(--mc-line)' strokeWidth='1' opacity='0.55' />
        <line x1={cx} y1={cy - 98} x2={cx} y2={cy + 98} stroke='var(--mc-line)' strokeWidth='1' opacity='0.55' />

        {/* Concentric rings */}
        {rings.map((r, i) => (
          <circle
            key={r}
            cx={cx}
            cy={cy}
            r={r}
            fill='none'
            stroke='var(--mc-line)'
            strokeWidth='1'
            strokeDasharray={i === 1 ? '3 4' : undefined}
            opacity={i === 3 ? 0.75 : 0.5}
          />
        ))}

        {/* Rotating sweep wedge */}
        <g className='aos-radar-sweep' style={{ transformOrigin: `${cx}px ${cy}px` }}>
          <path
            d={`M ${cx} ${cy} L ${cx} ${cy - 98} A 98 98 0 0 1 ${cx + 84.87} ${cy - 49} Z`}
            fill={`url(#${sweepId})`}
          />
          <line x1={cx} y1={cy} x2={cx} y2={cy - 98} stroke='var(--mc-ok)' strokeWidth='1.5' opacity='0.65' />
        </g>

        {/* Orbiting collective dots */}
        {nodes.map(node => (
          <g key={node.id} className='aos-radar-node'>
            <title>{`${node.name} (${node.status})`}</title>
            {node.status === 'active' && (
              <circle cx={node.x} cy={node.y} r='8' fill={node.color} opacity='0.22' className='aos-radar-pulse' />
            )}
            <circle
              cx={node.x}
              cy={node.y}
              r={node.status === 'active' ? 4.5 : 3.5}
              fill={node.color}
              stroke='var(--mc-surface)'
              strokeWidth='1.5'
            />
          </g>
        ))}

        {/* Center core */}
        <circle cx={cx} cy={cy} r='16' fill='var(--mc-surface)' stroke='var(--mc-line)' strokeWidth='1.5' />
        <circle cx={cx} cy={cy} r='5' fill={online > 0 ? 'var(--mc-ok)' : 'var(--mc-warn)'} />
      </svg>
      <div className='aos-radar-caption'>
        <span>COLLECTIVE RADAR</span>
        <strong>
          {online}/{total} online{active > 0 ? ` · ${active} working` : ''}
        </strong>
      </div>
    </div>
  )
}
