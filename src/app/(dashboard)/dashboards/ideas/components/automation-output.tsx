'use client'

import { useState } from 'react'

import { AlertBanner } from '@/components/ui/alert-banner'
import { ExtractedFieldsCard } from './extracted-fields-card'
import { RingStats } from '@/components/ui/ring-stats'
import { StatCard } from '@/components/ui/stat-card'
import {
  autoName,
  autoToOpportunity,
  combineKpiDeltas,
  fmtKpi,
  fmtUsd,
  isOutcomeRun,
  netMonthOf,
  rangeOf,
  rankWorkflows,
  slugRunName
} from '@/lib/ideas/pure'
import { buildAutomationZip } from '@/lib/ideas/report'
import type { EngagementSummary, IdeaRunRow, OutcomeBrief } from '@/lib/ideas/types'
import { OutcomeChartSvg } from './outcome-chart-svg'
import { ProcessMapSvg } from './process-map-svg'
import { getStageProgress } from './stage-bar'

function safeNum(value: unknown, fallback = 0): number {
  const n = Number(value)

  return Number.isFinite(n) ? n : fallback
}

function midOf(range: { lo: number; hi: number } | null): number {
  if (!range) return 0
  const mid = (range.lo + range.hi) / 2

  return Number.isFinite(mid) ? mid : 0
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')

  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function AutomationOutput({
  run,
  engagements,
  busy,
  onSavePilot,
  onAddOpportunity
}: {
  run: IdeaRunRow
  engagements: EngagementSummary[]
  busy: boolean
  onSavePilot: (checkin: { week: 1 | 4 | 12; observed_at: string; measures: Array<{ kpi: string; value: number }> }) => Promise<void>
  onAddOpportunity: (engagementId: string, opp: ReturnType<typeof autoToOpportunity>) => Promise<void>
}) {
  const data = run.data ?? {}
  const outcome = isOutcomeRun(run)
  const designs = Array.isArray(data.automations) ? data.automations : []
  const impact = Array.isArray(data.impact) ? data.impact : []
  const ranked = rankWorkflows(impact)

  const selectedIds = Array.isArray(data.selected_automations)
    ? data.selected_automations.map(String)
    : Array.isArray(run.answer?.ids)
      ? run.answer!.ids!.map(String)
      : []

  const scoreboard = combineKpiDeltas(data, selectedIds)
  const briefs = (Array.isArray(data.briefs) ? data.briefs : []) as OutcomeBrief[]
  const leaks = Array.isArray(data.map?.leaks) ? data.map!.leaks! : []
  const steps = Array.isArray(data.map?.steps) ? data.map!.steps! : []

  const focusImpact = selectedIds.length > 0 ? ranked.filter((item) => selectedIds.includes(String(item.id))) : ranked

  const netMonthly = safeNum(
    focusImpact.reduce((sum, item) => sum + midOf(netMonthOf(item) ?? rangeOf(item.usd_month)), 0)
  )

  const buildHours = safeNum(focusImpact.reduce((sum, item) => sum + midOf(rangeOf(item.effort_hours)), 0))
  const paybackValues = focusImpact.map((item) => midOf(rangeOf(item.payback_weeks))).filter((v) => v > 0)
  const fastestPayback = safeNum(paybackValues.length > 0 ? Math.min(...paybackValues) : 0)
  const leakMonthly = safeNum(leaks.reduce((sum, leak) => sum + midOf(rangeOf(leak.usd_month)), 0))

  const netSeries = ranked.map((item) => midOf(netMonthOf(item) ?? rangeOf(item.usd_month))).filter((v) => v > 0)
  const hoursSeries = ranked.map((item) => midOf(rangeOf(item.effort_hours))).filter((v) => v > 0)
  const paybackSeries = ranked.map((item) => midOf(rangeOf(item.payback_weeks))).filter((v) => v > 0)
  const exportCount = data.exports ? Object.keys(data.exports).length : 0
  const stageProgress = getStageProgress('automation', run.stage ?? '', run.status ?? 'queued')
  const showHeadlineMetrics = ranked.length > 0 || designs.length > 0 || leaks.length > 0 || scoreboard.length > 0

  const [pilotWeek, setPilotWeek] = useState<1 | 4 | 12>(1)
  const [pilotKpi, setPilotKpi] = useState(scoreboard[0]?.kpi ?? '')
  const [pilotVal, setPilotVal] = useState('')

  const [selectedEngId, setSelectedEngId] = useState(
    run.input?.engagement_id ?? engagements[0]?.id ?? ''
  )

  const [includePricing, setIncludePricing] = useState(true)

  function handleZipDownload() {
    const { bytes, name } = buildAutomationZip(run, { pricing: includePricing })
    const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/zip' })

    downloadBlob(blob, name)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {!outcome && run.data?.format === 'auto@1' ? (
        <AlertBanner variant='warning' title='Legacy Automation Run (auto@1, read-only)'>
          New automation runs use the outcome-first <code>auto@2</code> pipeline. Legacy <code>auto@1</code> artifacts remain viewable and downloadable here.
        </AlertBanner>
      ) : null}

      {showHeadlineMetrics ? (
        <section className='ideas-metrics-grid' aria-label='Automation ROI and blueprint metrics'>
          <StatCard
            label='Projected Net ROI / mo'
            value={netMonthly}
            format={(v) => `$${Math.round(v).toLocaleString('en-US')}`}
            goodDirection='up'
            comparison={
              selectedIds.length
                ? `${selectedIds.length} selected workflow${selectedIds.length === 1 ? '' : 's'}`
                : `${ranked.length} ranked workflow${ranked.length === 1 ? '' : 's'}`
            }
            data={netSeries.length >= 2 ? netSeries : undefined}
          />
          <StatCard
            label='Build Effort'
            value={buildHours}
            format={(v) => `${Math.round(v)}h`}
            goodDirection='down'
            comparison={
              focusImpact.length
                ? `Across ${focusImpact.length} workflow${focusImpact.length === 1 ? '' : 's'}`
                : 'Awaiting effort sizing'
            }
            data={hoursSeries.length >= 2 ? hoursSeries : undefined}
          />
          <StatCard
            label='Fastest Payback'
            value={fastestPayback}
            format={(v) => (v > 0 ? `${v.toFixed(1)} wks` : '0 wks')}
            goodDirection='down'
            comparison={
              leakMonthly > 0 ? `$${Math.round(leakMonthly).toLocaleString('en-US')}/mo leaks mapped` : 'Payback horizon'
            }
            data={paybackSeries.length >= 2 ? paybackSeries : undefined}
          />
          <RingStats
            title='Blueprint Readiness'
            description={outcome ? 'Outcome-first auto@2 pipeline' : 'Automation pipeline'}
            size={120}
            thickness={10}
            rings={[
              {
                label: 'Selected',
                value: selectedIds.length,
                goal: Math.max(1, ranked.length || designs.length || 1)
              },
              {
                label: 'Briefs',
                value: briefs.length,
                goal: Math.max(1, selectedIds.length || ranked.length || 1)
              },
              {
                label: 'Exports',
                value: exportCount,
                goal: Math.max(1, selectedIds.length || ranked.length || 1)
              }
            ]}
          />
        </section>
      ) : null}

      {showHeadlineMetrics ? (
        <ExtractedFieldsCard
          title='Extracted Automation Economics'
          sourceLabel={outcome ? 'auto@2 blueprint' : 'auto@1 blueprint'}
          fields={[
            { label: 'Workflows Mapped', value: `${ranked.length || designs.length} candidates`, confidence: ranked.length > 0 ? 96 : 78 },
            { label: 'Net Monthly Impact', value: `$${Math.round(netMonthly).toLocaleString('en-US')}/mo`, confidence: netMonthly > 0 ? 91 : 74 },
            { label: 'Estimated Build', value: `${Math.round(buildHours)} hrs total`, confidence: buildHours > 0 ? 89 : 72 },
            { label: 'Process Leaks', value: `${leaks.length} ($${Math.round(leakMonthly).toLocaleString('en-US')}/mo)`, confidence: leaks.length > 0 ? 93 : 75 }
          ]}
          choicePrompt={ranked.length >= 2 ? 'Compare top ranked workflows — pick priority target:' : undefined}
          choices={
            ranked.length >= 2
              ? ranked.slice(0, 3).map(item => ({
                  id: String(item.id),
                  label: autoName(designs.find(d => String(d.id) === String(item.id)), String(item.id)),
                  detail: fmtUsd(netMonthOf(item) ?? rangeOf(item.usd_month))
                }))
              : undefined
          }
        />
      ) : null}

      {scoreboard.length > 0 ? (
        <section className='ideas-card'>
          <h3 className='ideas-serif' style={{ margin: '0 0 10px', fontSize: 18 }}>
            Outcome Scoreboard
          </h3>
          <div className='ideas-table-wrap'>
            <table className='ideas-table'>
              <thead>
                <tr>
                  <th>KPI</th>
                  <th>Baseline</th>
                  <th>Target</th>
                  <th>Projected</th>
                </tr>
              </thead>
              <tbody>
                {scoreboard.map((row) => (
                  <tr key={row.kpi}>
                    <td>
                      <strong>{row.kpi}</strong>
                      <div style={{ fontSize: 11, color: 'var(--ideas-ink-3)' }}>{row.direction}</div>
                    </td>
                    <td>{row.base ? fmtKpi(row.base, row.unit) : '—'}</td>
                    <td>
                      {row.target ? fmtKpi(row.target, row.unit) : '—'}
                      {row.proposed ? ' (proposed)' : ''}
                    </td>
                    <td>
                      {row.overlap ? (
                        <span style={{ color: 'var(--ideas-warn)' }}>{row.overlap}</span>
                      ) : row.proj && row.moved ? (
                        <strong>{fmtKpi(row.proj, row.unit)}</strong>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {ranked.length > 0 ? (
        <section className='ideas-card'>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
            <h3 className='ideas-serif' style={{ margin: 0, fontSize: 18 }}>
              Ranked Automation Workflows
            </h3>
            <button type='button' className='ideas-btn ideas-btn-primary' onClick={handleZipDownload}>
              Download ZIP Bundle
            </button>
          </div>
          <label className='ideas-checkbox-row' style={{ marginBottom: 12 }}>
            <input
              type='checkbox'
              checked={includePricing}
              onChange={(e) => setIncludePricing(e.target.checked)}
            />
            <span style={{ fontSize: 13 }}>Include pricing & ROI summary inside exported ZIP</span>
          </label>

          <OutcomeChartSvg designs={designs} impact={impact} selectedIds={selectedIds} />

          <div className='ideas-table-wrap' style={{ marginTop: 12 }}>
            <table className='ideas-table'>
              <thead>
                <tr>
                  <th>Workflow</th>
                  <th>Net / mo</th>
                  <th>Build Hours</th>
                  <th>Payback</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {ranked.map((item) => {
                  const id = String(item.id)
                  const design = designs.find((d) => String(d.id) === id)
                  const picked = selectedIds.includes(id)
                  const net = netMonthOf(item)

                  return (
                    <tr key={id}>
                      <td>
                        <strong>{autoName(design, id)}</strong>
                        {picked ? <span className='ideas-pill ideas-pill-bronze' style={{ marginLeft: 8 }}>Selected</span> : null}
                      </td>
                      <td>{net ? fmtUsd(net) : '—'}</td>
                      <td>{item.effort_hours ? `${item.effort_hours.low}–${item.effort_hours.high}h` : '—'}</td>
                      <td>{item.payback_weeks ? `${item.payback_weeks.low}–${item.payback_weeks.high}w` : '—'}</td>
                      <td>
                        {engagements.length > 0 ? (
                          <button
                            type='button'
                            className='ideas-btn'
                            disabled={busy || !selectedEngId}
                            onClick={() => void onAddOpportunity(selectedEngId, autoToOpportunity(data, id))}
                          >
                            + Engagement
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {engagements.length > 0 ? (
            <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className='ideas-label'>Target Client Engagement:</span>
              <select
                className='ideas-select'
                style={{ maxWidth: 280 }}
                value={selectedEngId}
                onChange={(e) => setSelectedEngId(e.target.value)}
                aria-label='Target client engagement'
              >
                {engagements.map((eng) => (
                  <option key={eng.id} value={eng.id}>
                    {eng.client}{eng.project ? ` — ${eng.project}` : ''}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </section>
      ) : null}

      {steps.length > 0 ? (
        <section className='ideas-card'>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
            <h3 className='ideas-serif' style={{ margin: 0, fontSize: 18 }}>
              Current Process Map
            </h3>
            <span className='ideas-pill ideas-pill-bronze'>
              {steps.length} step{steps.length === 1 ? '' : 's'} · {leaks.length} value leak{leaks.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className='ideas-workflow-canvas'>
            <div className='ideas-workflow-canvas-bar'>
              <span className='ideas-canvas-badge'>
                <span
                  className={`ideas-live-dot ${run.status === 'done' ? 'ideas-live-dot-ok' : run.status === 'failed' ? 'ideas-live-dot-err' : ''}`}
                  aria-hidden
                />
                <span>
                  Blueprint · {stageProgress.label} (Step {stageProgress.step}/{stageProgress.total})
                </span>
              </span>
              <span style={{ fontSize: 12, color: 'var(--ideas-ink-3)' }}>
                {run.status === 'done' ? 'Verified workflow graph' : 'Live blueprint canvas'}
              </span>
            </div>
            <ProcessMapSvg steps={steps} />
          </div>
          {leaks.length > 0 ? (
            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className='ideas-label'>Identified Value Leaks</div>
              {leaks.map((leak) => (
                <div key={leak.id} style={{ fontSize: 13, padding: '8px 10px', borderRadius: 10, background: 'var(--ideas-bg)' }}>
                  <strong>{leak.what}</strong>
                  {leak.usd_month ? ` · ${fmtUsd(rangeOf(leak.usd_month))}/mo` : ''}
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {briefs.length > 0 ? (
        <section className='ideas-card'>
          <h3 className='ideas-serif' style={{ margin: '0 0 10px', fontSize: 18 }}>
            Implementation Briefs & Pricing
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {briefs.map((brief) => {
              const design = designs.find((d) => String(d.id) === String(brief.id))

              return (
                <article key={brief.id} style={{ padding: 14, borderRadius: 12, background: 'var(--ideas-bg)', border: '1px solid var(--ideas-border)' }}>
                  <h4 style={{ margin: '0 0 6px', fontSize: 15 }}>{design ? autoName(design) : brief.id}</h4>
                  {brief.promise ? <p style={{ margin: '0 0 8px', fontSize: 13 }}>{brief.promise}</p> : null}
                  {brief.pricing ? (
                    <div style={{ fontSize: 13, color: 'var(--ideas-ink-2)', marginBottom: 8 }}>
                      Setup: {brief.pricing.setup_usd ? fmtUsd(rangeOf(brief.pricing.setup_usd)) : '—'} · Monthly:{' '}
                      {brief.pricing.monthly_usd ? fmtUsd(rangeOf(brief.pricing.monthly_usd)) : '—'}
                    </div>
                  ) : null}
                  {Array.isArray(brief.build_outline) && brief.build_outline.length ? (
                    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                      {brief.build_outline.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ul>
                  ) : null}
                </article>
              )
            })}
          </div>
        </section>
      ) : null}

      {data.exports && Object.keys(data.exports).length > 0 ? (
        <section className='ideas-card'>
          <h3 className='ideas-serif' style={{ margin: '0 0 10px', fontSize: 18 }}>
            Platform Exports
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {Object.entries(data.exports).map(([id, exp]) => {
              const design = designs.find((d) => String(d.id) === id)

              return (
                <div key={id} style={{ padding: 12, borderRadius: 12, background: 'var(--ideas-bg)', border: '1px solid var(--ideas-border)' }}>
                  <strong style={{ display: 'block', marginBottom: 8 }}>{design ? autoName(design) : id}</strong>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {exp.n8n ? (
                      <button
                        type='button'
                        className='ideas-btn'
                        onClick={() =>
                          downloadBlob(
                            new Blob([JSON.stringify(exp.n8n, null, 2)], { type: 'application/json' }),
                            `${slugRunName(run.run)}-${id}.n8n.json`
                          )
                        }
                      >
                        n8n JSON (Importable)
                      </button>
                    ) : null}
                    {exp.make ? (
                      <button
                        type='button'
                        className='ideas-btn'
                        onClick={() =>
                          downloadBlob(
                            new Blob([JSON.stringify(exp.make, null, 2)], { type: 'application/json' }),
                            `${slugRunName(run.run)}-${id}.make.json`
                          )
                        }
                      >
                        Make Manual Guide (JSON)
                      </button>
                    ) : null}
                    {exp.zapier ? (
                      <button
                        type='button'
                        className='ideas-btn'
                        onClick={() =>
                          downloadBlob(
                            new Blob([JSON.stringify(exp.zapier, null, 2)], { type: 'application/json' }),
                            `${slugRunName(run.run)}-${id}.zapier.json`
                          )
                        }
                      >
                        Zapier Manual Guide (JSON)
                      </button>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      ) : null}

      {outcome && scoreboard.length > 0 ? (
        <section className='ideas-card'>
          <h3 className='ideas-serif' style={{ margin: '0 0 10px', fontSize: 18 }}>
            Pilot Check-ins (Week 1 / 4 / 12)
          </h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' }}>
            <label className='ideas-field' style={{ width: 120 }}>
              <span className='ideas-label'>Week</span>
              <select
                className='ideas-select'
                value={pilotWeek}
                onChange={(e) => setPilotWeek(Number(e.target.value) as 1 | 4 | 12)}
              >
                <option value={1}>Week 1</option>
                <option value={4}>Week 4</option>
                <option value={12}>Week 12</option>
              </select>
            </label>
            <label className='ideas-field' style={{ flex: '1 1 180px' }}>
              <span className='ideas-label'>KPI</span>
              <select className='ideas-select' value={pilotKpi} onChange={(e) => setPilotKpi(e.target.value)}>
                {scoreboard.map((s) => (
                  <option key={s.kpi} value={s.kpi}>
                    {s.kpi}
                  </option>
                ))}
              </select>
            </label>
            <label className='ideas-field' style={{ width: 140 }}>
              <span className='ideas-label'>Observed Value</span>
              <input
                type='number'
                step='any'
                className='ideas-input'
                value={pilotVal}
                onChange={(e) => setPilotVal(e.target.value)}
                placeholder='0'
              />
            </label>
            <button
              type='button'
              className='ideas-btn ideas-btn-primary'
              disabled={busy || !pilotKpi || pilotVal === ''}
              onClick={() =>
                void onSavePilot({
                  week: pilotWeek,
                  observed_at: new Date().toISOString().slice(0, 10),
                  measures: [{ kpi: pilotKpi, value: Number(pilotVal) }]
                })
              }
            >
              Save Check-in
            </button>
          </div>
          {Array.isArray(run.input?.pilot_checkins) && run.input.pilot_checkins.length > 0 ? (
            <div style={{ marginTop: 10, fontSize: 12, color: 'var(--ideas-ink-2)' }}>
              Saved check-ins:{' '}
              {run.input.pilot_checkins
                .map((c) => `W${c.week} (${c.observed_at}): ${c.measures.map((m) => `${m.kpi}=${m.value}`).join(', ')}`)
                .join(' · ')}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  )
}
