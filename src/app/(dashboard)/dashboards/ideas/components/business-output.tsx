'use client'

import { compareFinalists, slugRunName } from '@/lib/ideas/pure'
import { buildBusinessDocx } from '@/lib/ideas/report'
import type { BusinessBrief, IdeaRunRow } from '@/lib/ideas/types'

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
