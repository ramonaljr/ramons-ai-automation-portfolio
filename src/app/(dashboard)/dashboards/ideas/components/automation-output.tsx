'use client'

import { useState } from 'react'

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
        <div className='ideas-card' style={{ borderColor: 'var(--ideas-warn)' }}>
          <strong>Legacy Automation Run (`auto@1`, read-only)</strong>
          <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--ideas-ink-2)' }}>
            New automation runs use the outcome-first `auto@2` pipeline. Legacy `auto@1` artifacts remain viewable and downloadable here.
          </p>
        </div>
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
          <h3 className='ideas-serif' style={{ margin: '0 0 10px', fontSize: 18 }}>
            Current Process Map
          </h3>
          <ProcessMapSvg steps={steps} />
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
