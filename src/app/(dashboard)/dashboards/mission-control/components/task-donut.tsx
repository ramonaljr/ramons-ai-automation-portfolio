'use client'

export type TaskDonutSegment = {
  id: string
  label: string
  count: number
  pct: number
}

const SEGMENT_COLORS = [
  'var(--mc-ok)',
  'var(--mc-accent)',
  'var(--mc-warn)',
  '#6c8cff',
  '#b678ff',
  'var(--mc-secondary)'
]

export function TaskDonut({
  segments,
  totalCount,
  centerLabel = 'RUNS'
}: {
  segments: TaskDonutSegment[]
  totalCount?: number
  centerLabel?: string
}) {
  const nonZero = segments.filter(s => s.count > 0)
  const total = totalCount ?? nonZero.reduce((sum, s) => sum + s.count, 0)
  const size = 148
  const cx = size / 2
  const cy = size / 2
  const r = 52
  const circumference = 2 * Math.PI * r

  const arcs = nonZero.reduce<
    {
      id: string
      label: string
      count: number
      pct: number
      color: string
      dash: number
      offset: number
    }[]
  >((acc, seg, idx) => {
    const prevDash = acc.reduce((sum, item) => sum + item.dash, 0)
    const ratio = total > 0 ? seg.count / total : 0
    const dash = ratio * circumference
    const offset = -prevDash

    acc.push({
      ...seg,
      color: SEGMENT_COLORS[idx % SEGMENT_COLORS.length],
      dash,
      offset
    })

    return acc
  }, [])

  return (
    <div className='aos-donut-wrap'>
      <div className='aos-donut-chart'>
        <svg
          viewBox={`0 0 ${size} ${size}`}
          className='aos-donut-svg'
          role='img'
          aria-label={`Task distribution across ${nonZero.length} agents, ${total} total`}
        >
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill='none'
            stroke='var(--mc-raised)'
            strokeWidth='14'
          />
          {arcs.map(arc => (
            <circle
              key={arc.id}
              cx={cx}
              cy={cy}
              r={r}
              fill='none'
              stroke={arc.color}
              strokeWidth='14'
              strokeDasharray={`${arc.dash} ${circumference}`}
              strokeDashoffset={arc.offset}
              strokeLinecap='butt'
              style={{
                transition:
                  'stroke-dasharray 900ms cubic-bezier(0.16, 1, 0.3, 1), stroke-dashoffset 900ms cubic-bezier(0.16, 1, 0.3, 1)'
              }}
              transform={`rotate(-90 ${cx} ${cy})`}
            >
              <title>{`${arc.label}: ${arc.count} (${arc.pct}%)`}</title>
            </circle>
          ))}
        </svg>
        <div className='aos-donut-center'>
          <strong>{total}</strong>
          <span>{centerLabel}</span>
        </div>
      </div>

      <ul className='aos-donut-legend'>
        {arcs.length === 0 ? (
          <li className='aos-donut-empty'>No agent runs recorded yet.</li>
        ) : (
          arcs.slice(0, 5).map(arc => (
            <li key={arc.id}>
              <span className='aos-donut-dot' style={{ backgroundColor: arc.color }} aria-hidden='true' />
              <span className='aos-donut-name'>{arc.label}</span>
              <span className='aos-donut-val'>{arc.pct}%</span>
            </li>
          ))
        )}
      </ul>
    </div>
  )
}
