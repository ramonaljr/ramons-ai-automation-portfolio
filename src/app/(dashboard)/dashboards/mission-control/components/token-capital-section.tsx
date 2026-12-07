'use client'

import { EmptyState } from '@/components/ui/empty-state'
import { Progress } from '@/components/ui/progress'
import { buildCapitalRows, formatTokens, summarizeCapital } from '@/lib/mission-control/token-capital'

import { useTokenCapital } from './use-token-capital'

// Token capital: each agent's use today (UTC day) against its daily token budget, beside the roster.
// Read only. Budgets are tokens-first while the agents run on the ChatGPT login; a USD figure appears
// only for metered runs, and an agent held by its budget, missing usage or the API fallback says so.
export function TokenCapitalSection({ refreshKey }: { refreshKey: string }) {
  const capital = useTokenCapital(refreshKey)

  if (!capital?.available || capital.agents.length === 0) return null

  const rows = buildCapitalRows(capital)
  const summary = summarizeCapital(capital)
  const ceiling = capital.ownerCeiling.dailyTokenBudget

  return (
    <section className='aos-card aos-capital' aria-label='Token capital'>
      <header className='aos-card-head'>
        <div>
          <span className='aos-eyebrow'>BUDGETS · UTC DAY {capital.day ?? ''}</span>
          <h2>Token capital</h2>
        </div>
        <span className='aos-count-badge'>{formatTokens(summary.tokensToday)} used today</span>
      </header>

      <p className='aos-capital-note'>
        {summary.budgeted === 0
          ? 'No agent has a daily token budget yet, so none is held back by usage.'
          : `${summary.budgeted} of ${rows.length} agents have a daily token budget. An agent over its budget waits for the next UTC day; the others keep working.`}
        {ceiling !== null && ` Owner ceiling ${formatTokens(ceiling)} a day.`}
      </p>

      {summary.overCeiling && (
        <p className='aos-roster-error' role='status'>
          Agent budgets add up to {formatTokens(summary.budgetSum)} a day, above the owner ceiling of{' '}
          {formatTokens(ceiling ?? 0)}.
        </p>
      )}

      {summary.meteredRuns > 0 && (
        <p className='aos-roster-error' role='alert'>
          {summary.meteredRuns} {summary.meteredRuns === 1 ? 'run was' : 'runs were'} billed on the OpenAI API today.
          Agents without the API fallback are stopped.
        </p>
      )}

      {rows.length === 0 ? (
        <EmptyState size='sm' variant='first-use' title='No agents yet' description='Capital appears once the roster exists.' />
      ) : (
        <div className='aos-roster-scroll'>
          <table className='aos-roster-table aos-capital-table'>
            <thead>
              <tr>
                <th scope='col'>Agent</th>
                <th scope='col'>Used today</th>
                <th scope='col'>Budget</th>
                <th scope='col'>
                  <span className='sr-only'>Share of budget used</span>
                </th>
                <th scope='col'>Left</th>
                <th scope='col'>Runs</th>
                <th scope='col'>Month (est.)</th>
                <th scope='col'>Cost</th>
                <th scope='col'>State</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.id} data-status={row.status}>
                  <th scope='row'>{row.name}</th>
                  <td>{formatTokens(row.used)}</td>
                  <td>{row.budget === null ? '—' : formatTokens(row.budget)}</td>
                  <td className='aos-capital-bar'>
                    {row.percent === null ? (
                      <span className='aos-capital-nobar'>No limit</span>
                    ) : (
                      <Progress
                        size='sm'
                        tone={row.tone}
                        value={row.percent}
                        max={100}
                        showValue={false}
                        aria-label={`${row.name} used ${row.percent}% of its daily token budget`}
                      />
                    )}
                  </td>
                  <td>{row.remaining === null ? '—' : formatTokens(row.remaining)}</td>
                  <td>{row.runs}</td>
                  <td>{formatTokens(row.projectedMonth)}</td>
                  <td>{row.costUsd === null ? 'n/a (subscription)' : `$${row.costUsd.toFixed(4)}`}</td>
                  <td>
                    <span
                      className='aos-status-pill'
                      data-status={row.hold ? 'warn' : row.budget === null ? 'idle' : 'active'}
                    >
                      {row.label}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
