'use client'

import { useId } from 'react'

export type ChartTone = 'ok' | 'accent' | 'warn' | 'muted'

const toneVars: Record<ChartTone, string> = {
  ok: 'var(--mc-ok)',
  accent: 'var(--mc-accent)',
  warn: 'var(--mc-warn)',
  muted: 'var(--mc-muted)'
}

export function RadialGauge({
  value,
  tone = 'ok',
  size = 180,
  label,
  sublabel
}: {
  value: number
  tone?: ChartTone
  size?: number
  label?: string
  sublabel?: string
}) {
  const gradId = useId()
  const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0))
  const strokeWidth = 10
  const r = 74
  const cx = 100
  const cy = 96
  const startX = cx - r
  const startY = cy
  const endX = cx + r
  const endY = cy
  const arcLen = Math.PI * r
  const dashOffset = arcLen - (clamped / 100) * arcLen

  // Angle from PI (left) to 0 (right)
  const theta = Math.PI * (1 - clamped / 100)
  const dotX = cx + r * Math.cos(theta)
  const dotY = cy - r * Math.sin(theta)
  const color = toneVars[tone]

  return (
    <div className='mc-radial-gauge' style={{ maxWidth: size }}>
      <svg viewBox='0 0 200 112' className='mc-radial-svg' role='img' aria-label={label ? `${label}: ${clamped}%` : `${clamped}%`}>
        <defs>
          <linearGradient id={gradId} x1='0%' y1='0%' x2='100%' y2='0%'>
            <stop offset='0%' stopColor={color} stopOpacity='0.35' />
            <stop offset='100%' stopColor={color} stopOpacity='1' />
          </linearGradient>
        </defs>
        {/* Outer subtle tick track */}
        <path
          d={`M ${cx - (r + 12)} ${cy} A ${r + 12} ${r + 12} 0 0 1 ${cx + (r + 12)} ${cy}`}
          fill='none'
          stroke='var(--mc-line)'
          strokeWidth='2'
          strokeDasharray='2 6'
          opacity='0.8'
        />
        {/* Background track */}
        <path
          d={`M ${startX} ${startY} A ${r} ${r} 0 0 1 ${endX} ${endY}`}
          fill='none'
          stroke='var(--mc-raised)'
          strokeWidth={strokeWidth}
          strokeLinecap='round'
        />
        {/* Progress arc */}
        {clamped > 0 && (
          <path
            d={`M ${startX} ${startY} A ${r} ${r} 0 0 1 ${endX} ${endY}`}
            fill='none'
            stroke={`url(#${gradId})`}
            strokeWidth={strokeWidth}
            strokeLinecap='round'
            strokeDasharray={arcLen}
            strokeDashoffset={dashOffset}
          />
        )}
        {/* End indicator */}
        <circle cx={dotX} cy={dotY} r='5' fill='var(--mc-surface)' stroke={color} strokeWidth='2.5' />
      </svg>
      <div className='mc-radial-readout'>
        <strong>
          {clamped.toFixed(1).replace(/\.0$/, '')}
          <span>%</span>
        </strong>
        {sublabel && <small>{sublabel}</small>}
      </div>
    </div>
  )
}

export function MicroBarSparkline({
  values,
  tone = 'ok'
}: {
  values: number[]
  tone?: ChartTone
}) {
  const safe = values.length ? values : [0]
  const max = Math.max(1, ...safe)
  const color = toneVars[tone]

  return (
    <div className='mc-micro-bars' aria-hidden='true'>
      {safe.map((val, idx) => {
        const heightPct = Math.max(10, Math.round((val / max) * 100))

        return (
          <span
            key={idx}
            className='mc-micro-bar'
            style={{ height: `${heightPct}%`, backgroundColor: val > 0 ? color : 'var(--mc-line)' }}
          />
        )
      })}
    </div>
  )
}

export function SplineTrendChart({
  series,
  secondarySeries,
  labels
}: {
  series: number[]
  secondarySeries?: number[]
  labels: string[]
}) {
  const gradId = useId()
  const width = 340
  const height = 140
  const padX = 14
  const padTop = 14
  const padBot = 24
  const plotW = width - padX * 2
  const plotH = height - padTop - padBot

  const allVals = [...series, ...(secondarySeries ?? [])]
  const maxVal = Math.max(4, ...allVals)

  const toPoints = (arr: number[]) =>
    arr.map((v, i) => {
      const x = arr.length === 1 ? padX + plotW / 2 : padX + (i / (arr.length - 1)) * plotW
      const y = padTop + plotH - (v / maxVal) * plotH

      return { x, y }
    })

  const buildSmoothPath = (pts: { x: number; y: number }[]) => {
    if (pts.length === 0) return ''
    if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`

    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`

    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i]
      const p1 = pts[i + 1]
      const cx = ((p0.x + p1.x) / 2).toFixed(1)

      d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`
    }

    return d
  }

  const pts = toPoints(series)
  const linePath = buildSmoothPath(pts)

  const areaPath =
    pts.length > 0
      ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : ''

  const secPts = secondarySeries ? toPoints(secondarySeries) : []
  const secPath = secPts.length ? buildSmoothPath(secPts) : ''

  return (
    <div className='mc-spline-wrap'>
      <svg viewBox={`0 0 ${width} ${height}`} className='mc-spline-svg' role='img' aria-label='7-day activity trend'>
        <defs>
          <linearGradient id={gradId} x1='0' y1='0' x2='0' y2='1'>
            <stop offset='0%' stopColor='var(--mc-ok)' stopOpacity='0.28' />
            <stop offset='100%' stopColor='var(--mc-ok)' stopOpacity='0.0' />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((ratio, idx) => {
          const y = padTop + plotH * ratio

          return (
            <line
              key={idx}
              x1={padX}
              y1={y}
              x2={width - padX}
              y2={y}
              stroke='var(--mc-line)'
              strokeWidth='1'
              strokeDasharray='3 4'
              opacity='0.65'
            />
          )
        })}
        {secPath && (
          <path d={secPath} fill='none' stroke='var(--mc-muted)' strokeWidth='1.75' strokeDasharray='4 4' opacity='0.6' />
        )}
        {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
        {linePath && <path d={linePath} fill='none' stroke='var(--mc-ok)' strokeWidth='2.5' strokeLinecap='round' />}
        {pts.map((pt, i) => (
          <circle
            key={i}
            cx={pt.x}
            cy={pt.y}
            r='3'
            fill='var(--mc-surface)'
            stroke='var(--mc-ok)'
            strokeWidth='1.75'
          />
        ))}
        {labels.map((lbl, i) => {
          const x = labels.length === 1 ? padX + plotW / 2 : padX + (i / (labels.length - 1)) * plotW

          return (
            <text
              key={i}
              x={x}
              y={height - 6}
              textAnchor='middle'
              fill='var(--mc-muted)'
              fontSize='10'
              fontFamily='var(--mc-mono)'
            >
              {lbl}
            </text>
          )
        })}
      </svg>
    </div>
  )
}

export type DotColumn = {
  label: string
  fullLabel: string
  dots: ChartTone[]
}

export function DotMatrixChart({ columns }: { columns: DotColumn[] }) {
  const maxRows = 7

  return (
    <div className='mc-dot-matrix' role='img' aria-label='Department assignment distribution'>
      {columns.map(col => {
        const visible = col.dots.slice(0, maxRows)
        const emptyCount = Math.max(0, maxRows - visible.length)

        return (
          <div key={col.label} className='mc-dot-col' title={`${col.fullLabel}: ${col.dots.length} tasks`}>
            <div className='mc-dot-stack'>
              {Array.from({ length: emptyCount }).map((_, idx) => (
                <span key={`e-${idx}`} className='mc-matrix-dot' data-tone='empty' />
              ))}
              {visible.map((tone, idx) => (
                <span key={`d-${idx}`} className='mc-matrix-dot' data-tone={tone} />
              ))}
            </div>
            <span className='mc-dot-col-label'>{col.label}</span>
          </div>
        )
      })}
    </div>
  )
}

export function TickProgressBar({
  label,
  valueLabel,
  pct,
  tone = 'ok'
}: {
  label: string
  valueLabel: string
  pct: number
  tone?: ChartTone
}) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0))

  return (
    <div className='mc-tick-row'>
      <div className='mc-tick-head'>
        <span>{label}</span>
        <strong>{valueLabel}</strong>
      </div>
      <div className='mc-tick-track' role='progressbar' aria-valuenow={clamped} aria-valuemin={0} aria-valuemax={100}>
        <div className='mc-tick-fill' data-tone={tone} style={{ width: `${clamped}%` }} />
        <div className='mc-tick-rulers' aria-hidden='true' />
      </div>
    </div>
  )
}
