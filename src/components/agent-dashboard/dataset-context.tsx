'use client'

import { createContext, useContext, type ReactNode } from 'react'

import { BRIGHTFOLD_DATASET } from './brightfold-dataset'
import type { AuditRow, DashboardDataset, GradeInfo, RoleRecord, TaskRun } from './types'

export type { DashboardDataset }

const DatasetContext = createContext<DashboardDataset>(BRIGHTFOLD_DATASET)

export function DatasetProvider({
  dataset,
  children
}: {
  dataset: DashboardDataset
  children: ReactNode
}) {
  return <DatasetContext.Provider value={dataset}>{children}</DatasetContext.Provider>
}

export function useDataset(): DashboardDataset {
  return useContext(DatasetContext)
}

export function sumValues(values: number[]): number {
  return values.reduce((acc, value) => acc + value, 0)
}

export function resolveDatasetTaskId(dataset: DashboardDataset, taskIdOrDeptSlug: string): string {
  return dataset.deptToPrimaryTask[taskIdOrDeptSlug] ?? taskIdOrDeptSlug
}

export function getDatasetTaskById(dataset: DashboardDataset, taskId: string): TaskRun | undefined {
  return dataset.taskRuns.find(task => task.id === taskId)
}

export function getDatasetTasksByDept(dataset: DashboardDataset, deptSlug: string): TaskRun[] {
  return dataset.taskRuns.filter(task => task.deptSlug === deptSlug)
}

export function findDatasetRole(dataset: DashboardDataset, name: string): RoleRecord | undefined {
  return dataset.roles.find(role => role.name === name)
}

export function deptDisplayName(dataset: DashboardDataset, slug: string): string {
  return dataset.runs.find(run => run.slug === slug)?.department ?? dataset.runs[0]?.department ?? ''
}

export function normalizeDatasetDeptSlug(dataset: DashboardDataset, slug: string): string {
  const aliased = dataset.deptAliases?.[slug] ?? slug

  return dataset.runs.some(run => run.slug === aliased) ? aliased : dataset.defaultDeptSlug
}

export function gradeForDatasetScore(dataset: DashboardDataset, score: number): GradeInfo {
  if (score > 94) return { label: 'Great', tone: 'g', color: dataset.canvasTheme.olive }
  if (score > 89) return { label: 'Good', tone: 'k', color: dataset.canvasTheme.gradeGoodColor }

  return { label: 'Watch', tone: 'w', color: dataset.canvasTheme.gradeWatchColor }
}

export function buildDatasetAuditRows(dataset: DashboardDataset, approvedIds: Set<string>): AuditRow[] {
  const rows: AuditRow[] = []
  let index = 0

  for (const run of dataset.runs) {
    const taskId = resolveDatasetTaskId(dataset, run.slug)
    const waitingIndex = run.steps.findIndex(step => step.status === 'waiting')

    const visibleSteps = approvedIds.has(taskId)
      ? run.steps
      : run.steps.slice(0, waitingIndex >= 0 ? waitingIndex + 1 : run.steps.length)

    for (const step of visibleSteps) {
      const fromPlace = run.places.find(place => place.id === step.from)
      const minuteTotal = index * 5
      const hour = 9 + Math.floor(minuteTotal / 60)
      const minute = String(minuteTotal % 60).padStart(2, '0')

      rows.push({
        id: `${run.slug}-step-${index}`,
        time: `${hour}:${minute}`,
        actorName: fromPlace?.name ?? step.from,
        actorKind: fromPlace?.kind ?? 'automation',
        actorIcon: fromPlace?.icon ?? 'clipboard',
        title: step.title,
        deptSlug: run.slug,
        deptName: run.department,
        resultLabel: step.status === 'rejected' ? 'Sent back' : step.status === 'waiting' ? 'To owner' : 'Done',
        resultTone: step.status === 'rejected' ? 'w' : step.status === 'waiting' ? 'k' : 'g'
      })

      index += 1
    }
  }

  return rows.reverse()
}
