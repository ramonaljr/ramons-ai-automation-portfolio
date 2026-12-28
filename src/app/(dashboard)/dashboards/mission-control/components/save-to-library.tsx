'use client'

import { useState } from 'react'

import { BookmarkPlus, Check } from 'lucide-react'

import { missionAssignees, type Mission, type MissionAssignment } from '@/lib/mission-control/missions'
import { getSupabase } from '@/lib/supabase'

const MAX_CONTENT = 16_000

/** Turns an agent's submitted output into a Content library draft, so finished work isn't lost in the mission log. */
export function libraryDraftFor(mission: Mission, assignment: MissionAssignment) {
  const artifact = assignment.artifact

  const lines = [
    `# ${assignment.title}`,
    '',
    `Mission: ${mission.title}`,
    artifact ? `Output: ${artifact.kind}` : null,
    artifact?.reference ? `Reference: ${artifact.reference}` : null,
    '',
    artifact?.summary ?? ''
  ].filter((line): line is string => line !== null)

  const matchedDept = missionAssignees.find(
    entry =>
      entry.id.toLowerCase() === assignment.assignee.toLowerCase() ||
      entry.department.toLowerCase() === assignment.department.toLowerCase() ||
      entry.id.toLowerCase() === assignment.department.toLowerCase()
  )

  return {
    action: 'create' as const,
    engagementId: mission.engagementId ?? null,
    title: `${assignment.title} · ${mission.title}`.slice(0, 200),
    kind: 'artifact' as const,
    content: lines.join('\n').trim().slice(0, MAX_CONTENT),
    departments: matchedDept ? [matchedDept.id] : []
  }
}

export function SaveToLibraryButton({ mission, assignment }: { mission: Mission; assignment: MissionAssignment }) {
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [error, setError] = useState('')

  async function save() {
    if (state === 'saving' || state === 'saved') return
    setState('saving')
    setError('')

    try {
      const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

      const response = await fetch('/api/mission-control/library', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(libraryDraftFor(mission, assignment))
      })

      if (!response.ok) {
        const data = await response.json().catch(() => ({}))

        throw new Error(data.error || 'The library is unavailable.')
      }

      setState('saved')
    } catch (cause) {
      setState('error')
      setError(cause instanceof Error ? cause.message : 'The library is unavailable.')
    }
  }

  return (
    <span className='mc-save-library'>
      <button
        type='button'
        className='mc-btn-ghost'
        onClick={() => void save()}
        disabled={state === 'saving' || state === 'saved'}
        title='Save this output to the Content library'
      >
        {state === 'saved' ? <Check size={14} aria-hidden='true' /> : <BookmarkPlus size={14} aria-hidden='true' />}
        {state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved to Content' : 'Save to Content'}
      </button>
      {state === 'error' && (
        <span className='mc-note' role='alert'>
          {error}
        </span>
      )}
    </span>
  )
}
