type RepeatableTask = { title: string; status: string; missionTitle?: string; repeatCount?: number }

/**
 * Repeated mission steps (same mission, same step title, same lane) collapse into one card with a count,
 * so the board doesn't show the same card several times over. `laneOf` maps a status to its board lane.
 */
export function collapseRepeatedTasks<T extends RepeatableTask>(tasks: T[], laneOf: (status: string) => string): T[] {
  const byKey = new Map<string, T>()
  const out: T[] = []

  for (const task of tasks) {
    const key = [task.missionTitle ?? '', task.title.trim().toLowerCase(), laneOf(task.status)].join('\u0000')
    const existing = byKey.get(key)

    if (existing) {
      existing.repeatCount = (existing.repeatCount ?? 1) + 1
      continue
    }

    const copy = { ...task, repeatCount: 1 }

    byKey.set(key, copy)
    out.push(copy)
  }

  return out
}
