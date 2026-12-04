export type RuntimeDispatchSettings = {
  revision: number
  dispatchPaused: boolean
  maxConcurrent: number
  dailyTokenBudget: number | null
  dailyCostBudgetUsd: number | null
}

export function parseRuntimeLimits(input: unknown): RuntimeDispatchSettings | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null

  const { revision, dispatchPaused, maxConcurrent, dailyTokenBudget, dailyCostBudgetUsd } = input as Record<
    string,
    unknown
  >

  if (
    Object.keys(input).length !== 5 ||
    typeof revision !== 'number' ||
    !Number.isInteger(revision) ||
    revision < 1 ||
    revision > 2_147_483_646 ||
    typeof dispatchPaused !== 'boolean' ||
    typeof maxConcurrent !== 'number' ||
    !Number.isInteger(maxConcurrent) ||
    maxConcurrent < 1 ||
    maxConcurrent > 5 ||
    (dailyTokenBudget !== null &&
      (typeof dailyTokenBudget !== 'number' ||
        !Number.isInteger(dailyTokenBudget) ||
        dailyTokenBudget < 1 ||
        dailyTokenBudget > 100_000_000_000)) ||
    (dailyCostBudgetUsd !== null &&
      (typeof dailyCostBudgetUsd !== 'number' ||
        !Number.isFinite(dailyCostBudgetUsd) ||
        dailyCostBudgetUsd < 0.000001 ||
        dailyCostBudgetUsd > 1_000_000 ||
        Number(dailyCostBudgetUsd.toFixed(6)) !== dailyCostBudgetUsd))
  )
    return null

  return { revision, dispatchPaused, maxConcurrent, dailyTokenBudget, dailyCostBudgetUsd }
}
