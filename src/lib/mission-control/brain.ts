// The Brain: the owner's agent memories read as linked notes. Hermes proposes a memory after a run and
// the worker reads the active ones before the next run; this file adds what the notes need to be
// browsed: [[topic]] links and their backlinks, search, the notes behind one run, and a Markdown export.

type BrainMemory = {
  id: string
  engagementId: string | null
  profile: string
  kind: string
  content: string
  status: string
  missionId: string | null
  createdAt: string
}

export type BrainNote = BrainMemory & { title: string; topics: string[] }
export type BrainTopic = { name: string; key: string; notes: string[] }

const linkPattern = /\[\[([^[\]\n]{1,60})\]\]/g

export function topicKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

/** The [[topics]] a note links to, de-duplicated in the order they appear. */
export function noteTopics(content: string): string[] {
  const seen = new Set<string>()
  const topics: string[] = []

  for (const match of content.matchAll(linkPattern)) {
    const name = match[1].trim().replace(/\s+/g, ' ')
    const key = topicKey(name)

    if (name && !seen.has(key)) {
      seen.add(key)
      topics.push(name)
    }
  }

  return topics
}

/** A short title: the text before the first colon or full stop, without link brackets. */
export function noteTitle(content: string): string {
  const plain = content.replace(linkPattern, '$1').trim()
  const head = plain.split(/[:.\n]/)[0]?.trim() || plain
  const words = head.split(/\s+/)

  return words.length > 8 ? `${words.slice(0, 8).join(' ')}...` : head
}

export function buildBrain(memories: BrainMemory[]): { notes: BrainNote[]; topics: BrainTopic[] } {
  const notes = memories
    .filter(memory => memory.status !== 'archived')
    .map(memory => ({ ...memory, title: noteTitle(memory.content), topics: noteTopics(memory.content) }))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))

  const byKey = new Map<string, BrainTopic>()

  for (const note of notes) {
    for (const name of note.topics) {
      const key = topicKey(name)
      const topic = byKey.get(key) ?? { name, key, notes: [] }

      topic.notes.push(note.id)
      byKey.set(key, topic)
    }
  }

  const topics = [...byKey.values()].sort((a, b) => b.notes.length - a.notes.length || a.name.localeCompare(b.name))

  return { notes, topics }
}

/** Other notes that share a [[topic]] with this one: its backlinks. */
export function backlinks(note: BrainNote, notes: BrainNote[]): BrainNote[] {
  const keys = new Set(note.topics.map(topicKey))

  return notes.filter(other => other.id !== note.id && other.topics.some(name => keys.has(topicKey(name))))
}

/** Every word of the query must appear in the note, its topics, kind or profile. */
export function searchBrain(notes: BrainNote[], query: string): BrainNote[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)

  if (!words.length) return notes

  return notes.filter(note => {
    const haystack = [note.content, note.kind, note.profile, ...note.topics].join(' ').toLowerCase()

    return words.every(word => haystack.includes(word))
  })
}

/**
 * What a run drew on and what it left: the active notes that existed when it started and applied to
 * it (general ones, or its client's), and the notes proposed from it.
 */
export function runBrain(
  notes: BrainNote[],
  run: { id: string; createdAt: string; engagementId?: string | null }
): { read: BrainNote[]; written: BrainNote[] } {
  const started = Date.parse(run.createdAt)

  return {
    read: notes.filter(
      note =>
        note.status === 'active' &&
        note.missionId !== run.id &&
        Date.parse(note.createdAt) <= started &&
        (note.engagementId === null || note.engagementId === (run.engagementId ?? null))
    ),
    written: notes.filter(note => note.missionId === run.id)
  }
}

function line(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** One Markdown file: notes grouped by kind, each with its topics, source and date. */
export function brainMarkdown(notes: BrainNote[], exportedAt: string): string {
  const sections: string[] = [`# Mission Control Brain`, '', `Exported ${exportedAt}. ${notes.length} notes.`, '']

  for (const kind of ['decision', 'preference', 'fact']) {
    const group = notes.filter(note => note.kind === kind)

    if (!group.length) continue
    sections.push(`## ${kind[0].toUpperCase()}${kind.slice(1)}s`, '')

    for (const note of group) {
      const meta = [note.status, note.profile, note.createdAt.slice(0, 10)]

      if (note.topics.length) meta.push(note.topics.map(topic => `[[${topic}]]`).join(' '))
      sections.push(`- ${line(note.content)}`, `  - ${meta.join(' · ')}`)
    }

    sections.push('')
  }

  return `${sections.join('\n').trimEnd()}\n`
}
