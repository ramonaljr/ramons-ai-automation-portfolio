'use client'

import { ExtractedFieldsCard } from './extracted-fields-card'
import { RingStats } from '@/components/ui/ring-stats'
import { StatCard } from '@/components/ui/stat-card'
import { compareFinalists, slugRunName } from '@/lib/ideas/pure'
import { buildBusinessDocx } from '@/lib/ideas/report'
import type { BusinessBrief, IdeaRunRow } from '@/lib/ideas/types'

function safeNum(value: unknown, fallback = 0): number {
  const n = Number(value)

  return Number.isFinite(n) ? n : fallback
}

function recBadgeClass(rec?: string) {
  if (rec === 'build') return 'ideas-pill ideas-pill-ok'
  if (rec === 'narrow') return 'ideas-pill ideas-pill-warn'
  if (rec === 'skip') return 'ideas-pill ideas-pill-err'

  return 'ideas-pill'
}

export function BusinessOutput({ run }: { run: IdeaRunRow }) {
  const data = run.data ?? {}
  const ideas = Array.isArray(data.ideas) ? data.ideas : []
  const ranking = Array.isArray(data.ranking) ? data.ranking : []
  const rankMap = new Map(ranking.map((r) => [String(r.id), r]))

  const selectedIds = Array.isArray(data.selected_ideas)
    ? data.selected_ideas.map(String)
    : Array.isArray(run.answer?.ids)
      ? run.answer!.ids!.map(String)
      : []

  const briefs = (Array.isArray(data.briefs) ? data.briefs : []) as BusinessBrief[]
  const pains = Array.isArray(data.pains) ? data.pains : []
  const findings = Array.isArray(data.findings) ? data.findings : []
  const comparisons = compareFinalists(data, selectedIds.length ? selectedIds : ideas.map((i) => String(i.id)))

  const rankedScores = ranking.map((r) => safeNum(r.total)).filter((n) => n > 0)
  const rankedLabels = ranking.map((r) => ideas.find((i) => String(i.id) === String(r.id))?.title ?? String(r.id))

  const topRank = ranking.reduce<typeof ranking[number] | undefined>((best, cur) => {
    if (!best) return cur

    return safeNum(cur.total) > safeNum(best.total) ? cur : best
  }, undefined)

  const topScore = safeNum(topRank?.total)
  const scoreGoal = topScore > 25 ? 100 : 25
  const topIdeaTitle = topRank ? ideas.find((i) => String(i.id) === String(topRank.id))?.title ?? String(topRank.id) : ''
  const buildCount = ranking.filter((r) => r.recommendation === 'build').length
  const painSeverities = pains.map((p) => safeNum(p.severity)).filter((n) => n > 0)

  const avgPainSeverity =
    painSeverities.length > 0 ? painSeverities.reduce((sum, v) => sum + v, 0) / painSeverities.length : 0

  const showHeadlineMetrics = ideas.length > 0 || ranking.length > 0 || pains.length > 0

  function downloadDocx() {
    const { bytes, name } = buildBusinessDocx(run)

    const blob = new Blob([bytes as unknown as BlobPart], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    })

    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')

    a.href = url
    a.download = name || `${slugRunName(run.run)}-brief.docx`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {showHeadlineMetrics ? (
        <section className='ideas-metrics-grid' aria-label='Business opportunity metrics'>
          <StatCard
            label='Top Opportunity Score'
            value={topScore}
            format={(v) => `${Math.round(v)} / ${scoreGoal}`}
            comparison={topIdeaTitle || 'Awaiting judge ranking'}
            data={rankedScores.length >= 2 ? rankedScores : undefined}
            labels={rankedScores.length >= 2 ? rankedLabels : undefined}
          />
          <StatCard
            label='Avg Pain Severity'
            value={avgPainSeverity}
            format={(v) => `${v.toFixed(1)} / 10`}
            comparison={`${pains.length} validated pain${pains.length === 1 ? '' : 's'}`}
            data={painSeverities.length >= 2 ? painSeverities : undefined}
          />
          <RingStats
            title='Venture Readiness'
            description={`${ideas.length} ideas · ${findings.length} research sources`}
            size={120}
            thickness={10}
            rings={[
              {
                label: 'Top Score',
                value: topScore,
                goal: scoreGoal,
                format: (v) => `${Math.round(v)}`
              },
              {
                label: 'Build Picks',
                value: buildCount,
                goal: Math.max(1, ideas.length)
              },
              {
                label: 'Briefs',
                value: briefs.length,
                goal: Math.max(1, selectedIds.length || Math.min(3, ideas.length) || 1)
              }
            ]}
          />
        </section>
      ) : null}

      {ideas.length > 0 ? (
        <ExtractedFieldsCard
          title='Extracted Opportunity Fields'
          sourceLabel={`${findings.length} research sources`}
          fields={[
            { label: 'Top Venture', value: topIdeaTitle || String(ideas[0]?.title ?? 'Pending'), confidence: topScore > 0 ? Math.min(99, Math.round(72 + (topScore / scoreGoal) * 26)) : 78 },
            { label: 'Target Buyer', value: String(ideas[0]?.buyer ?? 'SMB / Operations'), confidence: ideas[0]?.buyer ? 92 : 74 },
            { label: 'Pain Signals', value: `${pains.length} validated (${avgPainSeverity.toFixed(1)}/10 avg)`, confidence: pains.length > 0 ? 94 : 70 },
            { label: 'Build Picks', value: `${buildCount} recommended`, confidence: ranking.length > 0 ? 91 : 72 }
          ]}
          choicePrompt={ideas.length >= 2 ? 'Compare top shortlist candidates — pick primary focus:' : undefined}
          choices={
            ideas.length >= 2
              ? ideas.slice(0, 3).map(idea => {
                  const r = rankMap.get(String(idea.id))

                  return {
                    id: String(idea.id),
                    label: idea.title,
                    detail: r?.total != null ? `Score ${r.total}` : 'Shortlist'
                  }
                })
              : undefined
          }
        />
      ) : null}

      {ideas.length > 0 ? (
        <section className='ideas-card'>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
            <h3 className='ideas-serif' style={{ margin: 0, fontSize: 18 }}>
              Shortlist & Judge Verdict
            </h3>
            <button type='button' className='ideas-btn ideas-btn-primary' onClick={downloadDocx}>
              Download .docx Report
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {ideas.map((idea) => {
              const rank = rankMap.get(String(idea.id))
              const isPicked = selectedIds.includes(String(idea.id))

              return (
                <article
                  key={idea.id}
                  style={{
                    padding: 14,
                    borderRadius: 12,
                    background: 'var(--ideas-bg)',
                    border: isPicked ? '1px solid var(--ideas-accent)' : '1px solid var(--ideas-border)'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <strong style={{ fontSize: 15 }}>
                      {rank?.rank != null ? `#${rank.rank} ` : ''}
                      {idea.title}
                    </strong>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {idea.seed ? <span className='ideas-pill ideas-pill-bronze'>Seed Idea</span> : null}
                      {rank?.recommendation ? (
                        <span className={recBadgeClass(rank.recommendation)}>
                          {rank.recommendation.toUpperCase()}
                        </span>
                      ) : null}
                      {rank?.total != null ? <span className='ideas-pill'>Score {rank.total}</span> : null}
                      {isPicked ? <span className='ideas-pill ideas-pill-bronze'>Finalist</span> : null}
                    </div>
                  </div>
                  {idea.buyer ? (
                    <div style={{ fontSize: 12, color: 'var(--ideas-ink-3)', marginTop: 4 }}>Buyer: {idea.buyer}</div>
                  ) : null}
                  {idea.pitch ? <p style={{ margin: '8px 0 0', fontSize: 13 }}>{idea.pitch}</p> : null}
                  {rank?.validation_question ? (
                    <div style={{ marginTop: 8, fontSize: 12, color: 'var(--ideas-ink-2)' }}>
                      <strong>Key validation question:</strong> {rank.validation_question}
                    </div>
                  ) : null}
                </article>
              )
            })}
          </div>
        </section>
      ) : null}

      {comparisons.length > 0 ? (
        <section className='ideas-card'>
          <h3 className='ideas-serif' style={{ margin: '0 0 10px', fontSize: 18 }}>
            Finalist Comparison
          </h3>
          <div className='ideas-table-wrap'>
            <table className='ideas-table'>
              <thead>
                <tr>
                  <th>Idea</th>
                  <th>Score</th>
                  <th>Recommendation</th>
                  <th>Validation Question</th>
                </tr>
              </thead>
              <tbody>
                {comparisons.map((c) => (
                  <tr key={c.id}>
                    <td><strong>{c.title}</strong></td>
                    <td>{c.total ?? '—'}</td>
                    <td>{c.recommendation ? c.recommendation.toUpperCase() : '—'}</td>
                    <td>{c.validation_question ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {briefs.length > 0 ? (
        <section className='ideas-card'>
          <h3 className='ideas-serif' style={{ margin: '0 0 10px', fontSize: 18 }}>
            Refined Venture Briefs & Economics
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {briefs.map((brief) => {
              const idea = ideas.find((i) => String(i.id) === String(brief.id))

              return (
                <article key={brief.id} style={{ padding: 14, borderRadius: 12, background: 'var(--ideas-bg)', border: '1px solid var(--ideas-border)' }}>
                  <h4 style={{ margin: '0 0 8px', fontSize: 15 }}>{idea?.title ?? brief.id}</h4>
                  {brief.problem ? <p style={{ margin: '0 0 6px', fontSize: 13 }}><strong>Problem:</strong> {brief.problem}</p> : null}
                  {brief.solution ? <p style={{ margin: '0 0 6px', fontSize: 13 }}><strong>Solution:</strong> {brief.solution}</p> : null}
                  {brief.mvp ? <p style={{ margin: '0 0 6px', fontSize: 13 }}><strong>MVP:</strong> {brief.mvp}</p> : null}
                  {brief.first_customers ? <p style={{ margin: '0 0 6px', fontSize: 13 }}><strong>First Customers:</strong> {brief.first_customers}</p> : null}
                  {brief.economics ? (
                    <div style={{ marginTop: 8, padding: 10, borderRadius: 10, background: 'var(--ideas-surface-2)', fontSize: 13 }}>
                      <strong>Unit Economics</strong>
                      <div>Pricing: {brief.economics.pricing_model ?? '—'}</div>
                      <div>WTP Evidence: {brief.economics.target_wtp_evidence ?? '—'}</div>
                      <div>Build Cost: {brief.economics.estimated_build_cost ?? '—'}</div>
                      <div>Path to $10k MRR: {brief.economics.path_to_first_10k_mrr ?? '—'}</div>
                    </div>
                  ) : null}
                  {Array.isArray(brief.next_steps) && brief.next_steps.length ? (
                    <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13 }}>
                      {brief.next_steps.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                  ) : null}
                </article>
              )
            })}
          </div>
        </section>
      ) : null}

      {pains.length > 0 ? (
        <section className='ideas-card'>
          <h3 className='ideas-serif' style={{ margin: '0 0 10px', fontSize: 18 }}>
            Market Pains ({pains.length})
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {pains.map((p) => (
              <div key={p.id} style={{ padding: 10, borderRadius: 10, background: 'var(--ideas-bg)', fontSize: 13 }}>
                <strong>{p.pain}</strong>
                {p.severity != null ? <span style={{ color: 'var(--ideas-ink-3)' }}> · Severity {p.severity}/10</span> : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {findings.length > 0 ? (
        <section className='ideas-card'>
          <h3 className='ideas-serif' style={{ margin: '0 0 10px', fontSize: 18 }}>
            Research Sources ({findings.length})
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {findings.map((f) => (
              <div key={f.id} style={{ padding: 10, borderRadius: 10, background: 'var(--ideas-bg)', fontSize: 13 }}>
                <div>{f.finding}</div>
                {f.source ? (
                  <div style={{ fontSize: 12, color: 'var(--ideas-ink-3)', marginTop: 4 }}>{f.source}</div>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}
