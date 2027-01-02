'use client'

import { useMemo, useState, type CSSProperties } from 'react'

import { motion, useReducedMotion } from 'motion/react'

import { sumValues, useDataset } from '../dataset-context'
import { BadgePill, KpiCard, PageHeader, PillTabs, Ring, Sparkline } from '../ui'

type Timeframe = '7d' | '14d'

function areaLinePath(values: number[], maxVal: number): string {
  const stepX = values.length > 1 ? 600 / (values.length - 1) : 600

  return values
    .map((val, idx) => {
      const x = idx * stepX
      const y = 190 - (val / maxVal) * 168

      return `${idx === 0 ? 'M' : 'L'}${x} ${y}`
    })
    .join('')
}

export function AnalyticsView() {
  const reduced = useReducedMotion()
  const dataset = useDataset()
  const theme = dataset.canvasTheme
  const [timeframe, setTimeframe] = useState<Timeframe>('7d')
  const [hoverDay, setHoverDay] = useState<number | null>(null)
  const [hoverDeptBar, setHoverDeptBar] = useState<string | null>(null)
  const [hoverSlice, setHoverSlice] = useState<string | null>(null)
  const [hoverChannel, setHoverChannel] = useState<string | null>(null)

  const currentSeries = useMemo(
    () => (timeframe === '7d' ? dataset.perDay : dataset.perDay.map((val, i) => val + (dataset.lastWeekSeries[i] ?? 0))),
    [dataset.lastWeekSeries, dataset.perDay, timeframe]
  )

  const compareSeries = useMemo(
    () =>
      timeframe === '7d'
        ? dataset.lastWeekSeries
        : dataset.lastWeekSeries.map((val, i) => Math.round(val * 1.65 + (i % 2 === 0 ? 4 : 6))),
    [dataset.lastWeekSeries, timeframe]
  )

  const currentTotal = useMemo(() => sumValues(currentSeries), [currentSeries])
  const compareTotal = useMemo(() => sumValues(compareSeries), [compareSeries])

  const growthPercent = useMemo(
    () => Math.round((currentTotal / Math.max(compareTotal, 1) - 1) * 100),
    [compareTotal, currentTotal]
  )

  const areaMax = useMemo(
    () => Math.max(Math.ceil(Math.max(...currentSeries, ...compareSeries, 1) * 1.15), 10),
    [compareSeries, currentSeries]
  )

  const deptShares = useMemo(() => {
    const multiplier = timeframe === '7d' ? 1 : 1.85

    const raw = dataset.runs.map(run => {
      const total = Math.round(sumValues(dataset.weekByDept[run.slug] ?? []) * multiplier)
      const baseTotal = Math.round((dataset.weekTotal || 1) * multiplier)
      const percent = (total / Math.max(baseTotal, 1)) * 100

      return { run, total, percent }
    })

    return raw.map((item, idx) => {
      const start = raw.slice(0, idx).reduce((acc, prev) => acc + prev.percent, 0)

      return {
        slug: item.run.slug,
        name: item.run.department,
        total: item.total,
        percent: item.percent,
        rounded: Math.round(item.percent),
        dashArray: `${Math.max(item.percent - 1.2, 0)} ${101.2 - item.percent}`,
        dashOffset: -start,
        color: dataset.deptHues[item.run.slug] ?? theme.olive
      }
    })
  }, [dataset.deptHues, dataset.runs, dataset.weekByDept, dataset.weekTotal, theme.olive, timeframe])

  const channels = useMemo(
    () =>
      dataset.messageChannels.map(ch => ({
        ...ch,
        count: timeframe === '7d' ? ch.count : Math.round(ch.count * 1.9)
      })),
    [dataset.messageChannels, timeframe]
  )

  const stepTimes = useMemo(
    () =>
      dataset.avgStepTimes.map((item, idx) => ({
        ...item,
        seconds: timeframe === '7d' ? item.seconds : item.seconds + (idx % 2 === 0 ? 0 : 1)
      })),
    [dataset.avgStepTimes, timeframe]
  )

  const thisWeekLine = useMemo(() => areaLinePath(currentSeries, areaMax), [areaMax, currentSeries])
  const lastWeekLine = useMemo(() => areaLinePath(compareSeries, areaMax), [areaMax, compareSeries])
  const thisWeekFill = `${thisWeekLine}L600 190L0 190Z`

  const maxStepSeconds = Math.max(...stepTimes.map(item => item.seconds), 1)
  const maxChannelCount = Math.max(...channels.map(item => item.count), 1)

  const activeDayIdx = hoverDay ?? dataset.days.length - 1
  const activeDayVal = currentSeries[activeDayIdx] ?? 0
  const activeDayPrev = compareSeries[activeDayIdx] ?? 0
  const activeDayLeftPct = (activeDayIdx / Math.max(dataset.days.length - 1, 1)) * 100
  const activeDayTopPct = Math.max(24, Math.min(82, ((190 - (activeDayVal / areaMax) * 168) / 200) * 100))

  const activeTipTransform =
    activeDayIdx === 0
      ? 'translate(0, calc(-100% - 10px))'
      : activeDayIdx === dataset.days.length - 1
        ? 'translate(-100%, calc(-100% - 10px))'
        : 'translate(-50%, calc(-100% - 10px))'

  const activeSlice = deptShares.find(item => item.slug === hoverSlice) ?? null
  const rftPct = timeframe === '7d' ? dataset.copy.analytics.rightFirstTime7d : dataset.copy.analytics.rightFirstTime14d
  const rftDelta = timeframe === '7d' ? dataset.copy.analytics.rightFirstTimeDelta7d : dataset.copy.analytics.rightFirstTimeDelta14d

  return (
    <div className="bfs-view">
      <PageHeader
        title="Analytics"
        description={dataset.copy.analytics.description}
        actions={
          <div className="bfs-hd">
            <PillTabs
              options={[
                { id: '7d' as const, label: 'This week' },
                { id: '14d' as const, label: 'Last 14 days' }
              ]}
              value={timeframe}
              onChange={setTimeframe}
              layoutId={`bfs-analytics-range-${dataset.id}`}
              ariaLabel="Select analytics timeframe"
            />
          </div>
        }
      />

      <div className="bfs-kpis bfs-kpis-4">
        <KpiCard
          title="Hand-offs"
          value={currentTotal}
          detail={
            <>
              <em>{growthPercent >= 0 ? `+${growthPercent}%` : `${growthPercent}%`}</em>{' '}
              on prior period
            </>
          }
          visual={<Sparkline values={currentSeries} />}
        />
        <KpiCard
          title="Caught before you"
          value={timeframe === '7d' ? dataset.copy.analytics.caught7d : dataset.copy.analytics.caught14d}
          detail="Mistakes sent back and fixed"
          visual={
            <Sparkline
              values={timeframe === '7d' ? dataset.copy.analytics.caught7dBars : dataset.copy.analytics.caught14dBars}
              bars
            />
          }
        />
        <KpiCard
          title="Average step"
          value={dataset.copy.analytics.avgStepValue}
          detail={dataset.copy.analytics.avgStepDetail}
        />
        <KpiCard
          title="Right first time"
          value={`${rftPct}%`}
          detail={
            <>
              <em>+{rftDelta}</em> on prior period
            </>
          }
          visual={
            <Ring
              value={rftPct}
              label="right first time"
              color={theme.olive}
              size={56}
              showPercent
            />
          }
        />
      </div>

      <div className="bfs-side2 bfs-side2-even">
        <section className="bfs-card">
          <header className="mb-3">
            <div>
              <h2>{timeframe === '7d' ? 'Hand-offs over the week' : 'Hand-offs over 14 days'}</h2>
              <p className="bfs-leg2">
                <span>{timeframe === '7d' ? 'This week' : 'Current 14 days'}</span>
                <span>{timeframe === '7d' ? 'Last week' : 'Prior 14 days'}</span>
              </p>
            </div>
            <span className="bfs-tag text-xs">
              {timeframe === '7d'
                ? `${dataset.weekTotal} vs ${dataset.lastWeekTotal}`
                : `${currentTotal} vs ${compareTotal}`}
            </span>
          </header>

          <div
            className="bfs-chart-wrap"
            onPointerLeave={() => setHoverDay(null)}
            onPointerMove={event => {
              const rect = event.currentTarget.getBoundingClientRect()
              const ratio = (event.clientX - rect.left) / Math.max(rect.width, 1)
              const idx = Math.max(0, Math.min(dataset.days.length - 1, Math.round(ratio * Math.max(dataset.days.length - 1, 1))))

              setHoverDay(idx)
            }}
          >
            <motion.svg
              key={timeframe}
              className="bfs-ar"
              viewBox="0 0 600 200"
              preserveAspectRatio="none"
              role="img"
              aria-label="Hand-offs per day, current period compared with prior period"
              initial={reduced ? false : { clipPath: 'inset(-10px 100% -10px 0)' }}
              animate={{ clipPath: 'inset(-10px -4px -10px 0)' }}
              transition={{ duration: 0.75, ease: [0.2, 0.8, 0.2, 1] }}
            >
              {[0, 1, 2, 3].map(idx => (
                <path key={idx} className="bfs-gl" d={`M0 ${20 + idx * 56.6}H600`} />
              ))}
              <path className="bfs-o" d={lastWeekLine} />
              <path className="bfs-f" d={thisWeekFill} />
              <path className="bfs-n" pathLength={1} d={thisWeekLine} />
            </motion.svg>
            <div
              className="bfs-chart-tip"
              style={{
                left: `${activeDayLeftPct}%`,
                top: `${activeDayTopPct}%`,
                transform: activeTipTransform
              }}
              aria-live="polite"
            >
              <small>{dataset.days[activeDayIdx]}</small>
              {activeDayVal}{' '}
              <span className="font-normal" style={{ color: theme.chartCompareText }}>
                vs {activeDayPrev}
              </span>
            </div>
          </div>

          <div className="bfs-days bfs-days-static">
            {dataset.days.map((day, idx) => (
              <button
                key={day}
                type="button"
                aria-pressed={activeDayIdx === idx}
                onFocus={() => setHoverDay(idx)}
                onClick={() => setHoverDay(idx)}
              >
                {day}
              </button>
            ))}
          </div>
        </section>

        <section className="bfs-card">
          <h2>Average step time</h2>
          <p className="text-[0.88rem] text-[var(--bfs-text)]">Seconds, by built department</p>
          <div className="bfs-vb">
            {stepTimes.map((item, idx) => {
              const hovered = hoverDeptBar === item.label
              const shortLabel = dataset.copy.analytics.deptShortLabels?.[item.label] ?? item.label

              return (
                <div key={item.label} className="bfs-bar-interactive">
                  <b className="bfs-tn text-[0.9rem]">{item.seconds} s</b>
                  <motion.i
                    tabIndex={0}
                    role="img"
                    aria-label={`${item.label}: ${item.seconds} seconds average step`}
                    onMouseEnter={() => setHoverDeptBar(item.label)}
                    onMouseLeave={() => setHoverDeptBar(null)}
                    onFocus={() => setHoverDeptBar(item.label)}
                    onBlur={() => setHoverDeptBar(null)}
                    style={{
                      height: `${(item.seconds / maxStepSeconds) * 72}%`,
                      background: item.color
                    }}
                    initial={reduced ? false : { scaleY: 0 }}
                    animate={{ scaleY: 1, opacity: hoverDeptBar && !hovered ? 0.55 : 1 }}
                    transition={{ duration: 0.45, delay: reduced ? 0 : idx * 0.06, ease: [0.2, 0.8, 0.2, 1] }}
                  />
                  <span className="truncate">{shortLabel}</span>
                </div>
              )
            })}
          </div>
          <p className="mt-2 min-h-[1.25rem] text-center text-xs text-[var(--bfs-text)]" aria-live="polite">
            {hoverDeptBar
              ? `${hoverDeptBar} averages ${stepTimes.find(i => i.label === hoverDeptBar)?.seconds ?? 0} s per automated step.`
              : 'Hover or focus a bar to inspect step timing.'}
          </p>
        </section>
      </div>

      <div className="bfs-two">
        <section className="bfs-card">
          <h2>Work by department</h2>
          <p className="text-[0.88rem] text-[var(--bfs-text)]">
            {dataset.copy.analytics.workByDeptDesc}
          </p>
          <div className="bfs-donut">
            <motion.svg
              key={timeframe}
              viewBox="0 0 42 42"
              role="img"
              aria-label="Share of hand-offs by built department"
              className="bfs-donut-interactive"
              initial={reduced ? false : { rotate: -140, scale: 0.88, opacity: 0 }}
              animate={{ rotate: 0, scale: 1, opacity: 1 }}
              transition={{ duration: 0.7, ease: [0.2, 0.8, 0.2, 1] }}
            >
              {deptShares.map(share => {
                const active = hoverSlice === share.slug

                return (
                  <circle
                    key={share.slug}
                    cx="21"
                    cy="21"
                    r="15.9"
                    pathLength={100}
                    stroke={share.color}
                    strokeDasharray={share.dashArray}
                    strokeDashoffset={share.dashOffset}
                    tabIndex={0}
                    aria-label={`${share.name}: ${share.total} hand-offs (${share.rounded}%)`}
                    onMouseEnter={() => setHoverSlice(share.slug)}
                    onMouseLeave={() => setHoverSlice(null)}
                    onFocus={() => setHoverSlice(share.slug)}
                    onBlur={() => setHoverSlice(null)}
                    style={{
                      opacity: hoverSlice && !active ? 0.45 : 1,
                      cursor: 'pointer',
                      transition: 'opacity 0.2s'
                    }}
                  />
                )
              })}
            </motion.svg>
            <div className="min-w-0 flex-1 space-y-3">
              <ul className="bfs-leg">
                {deptShares.map(share => (
                  <li
                    key={share.slug}
                    className="cursor-pointer rounded-lg px-2 py-1 transition-colors hover:bg-[var(--bfs-bg)]"
                    onMouseEnter={() => setHoverSlice(share.slug)}
                    onMouseLeave={() => setHoverSlice(null)}
                  >
                    <i className="bfs-hue" style={{ background: share.color }} aria-hidden="true" />
                    <span>{share.name}</span>
                    <b>{share.rounded}%</b>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-[var(--bfs-text)]" aria-live="polite">
                {activeSlice
                  ? `${activeSlice.name}: ${activeSlice.total} hand-offs (${activeSlice.rounded}%)`
                  : 'Hover a slice to see exact hand-off counts.'}
              </p>
            </div>
          </div>
        </section>

        <section className="bfs-card">
          <h2>{dataset.copy.analytics.channelsHeading ?? 'Where messages come in'}</h2>
          <p className="text-[0.88rem] text-[var(--bfs-text)]">
            {timeframe === '7d'
              ? dataset.copy.analytics.channelsSubtitle7d
              : dataset.copy.analytics.channelsSubtitle14d}
          </p>
          <div className="bfs-vb">
            {channels.map((channel, idx) => {
              const hovered = hoverChannel === channel.label

              return (
                <div key={channel.label} className="bfs-bar-interactive">
                  <b className="bfs-tn text-[0.9rem]">{channel.count}</b>
                  <motion.i
                    tabIndex={0}
                    role="img"
                    aria-label={`${channel.label}: ${channel.count} messages`}
                    onMouseEnter={() => setHoverChannel(channel.label)}
                    onMouseLeave={() => setHoverChannel(null)}
                    onFocus={() => setHoverChannel(channel.label)}
                    onBlur={() => setHoverChannel(null)}
                    style={{
                      height: `${(channel.count / maxChannelCount) * 72}%`,
                      background: channel.color
                    }}
                    initial={reduced ? false : { scaleY: 0 }}
                    animate={{ scaleY: 1, opacity: hoverChannel && !hovered ? 0.55 : 1 }}
                    transition={{ duration: 0.45, delay: reduced ? 0 : idx * 0.05, ease: [0.2, 0.8, 0.2, 1] }}
                  />
                  <span>{channel.label}</span>
                </div>
              )
            })}
          </div>
          <p className="mt-2 min-h-[1.25rem] text-center text-xs text-[var(--bfs-text)]" aria-live="polite">
            {hoverChannel
              ? `${hoverChannel}: ${channels.find(c => c.label === hoverChannel)?.count ?? 0} sample messages in this period.`
              : 'Hover or focus a channel bar to inspect message count.'}
          </p>
        </section>
      </div>

      <section className="bfs-card overflow-hidden">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2>Deterministic Rule Eval Scorecard</h2>
            <p className="text-[0.86rem] text-[var(--bfs-text)]">
              Pass rates across fixed rule checks executed before {dataset.copy.analytics.approvalOwnerLabel ?? `${dataset.ownerLabel} approval`}.
            </p>
          </div>
          <BadgePill tone="g">100% deterministic</BadgePill>
        </div>
        <div className="bfs-tbl bfs-tbl-stack" style={{ '--c': '1.5fr 1fr .8fr .7fr .8fr 1.6fr' } as CSSProperties}>
          <div className="bfs-tr bfs-th">
            <span>Rule Check</span>
            <span>Department</span>
            <span>Passed / Total</span>
            <span>Pass Rate</span>
            <span>Caught</span>
            <span>Note</span>
          </div>
          {dataset.brain.evalMetrics.map(metric => {
            const pct = Math.round((metric.passed / Math.max(metric.total, 1)) * 100)

            return (
              <div key={metric.id} className="bfs-tr">
                <b className="text-[0.88rem] text-[var(--bfs-ink)]">{metric.ruleName}</b>
                <span className="bfs-x">{metric.deptName}</span>
                <span className="bfs-x bfs-x-keep bfs-tn">
                  {metric.passed} / {metric.total} passed · {metric.caughtBeforeApproval} caught
                </span>
                <BadgePill tone="g">{pct}%</BadgePill>
                <span className="bfs-x bfs-tn">{metric.caughtBeforeApproval}</span>
                <span className="bfs-x bfs-x-keep">{metric.note}</span>
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}
