import type {
  AlreadyReportedItem,
  AskTeamPreset,
  ClientIndexRecord,
  MemoryFact,
  OwnerRuleItem
} from './types'

const STOP_WORDS = new Set([
  'what',
  'does',
  'this',
  'that',
  'should',
  'would',
  'could',
  'before',
  'after',
  'when',
  'where',
  'with',
  'from',
  'about',
  'have',
  'been',
  'will',
  'rule',
  'rules',
  'team',
  'system',
  'your',
  'they',
  'them',
  'into',
  'for',
  'the',
  'and',
  'are',
  'was',
  'were',
  'why',
  'how',
  'can',
  'our',
  'not',
  'any',
  'all',
  'who',
  'which',
  'there',
  'their',
  'only',
  'also',
  'more',
  'than',
  'then',
  'doesnt',
  'cant',
  'wont'
])

export function tokenizeBrainQuery(raw: string): string[] {
  const cleaned = raw
    .toLowerCase()
    .replace(/['’]s\b/g, ' ')
    .replace(/[^a-z0-9₱$-]+/g, ' ')
    .trim()

  if (!cleaned) return []

  const seen = new Set<string>()
  const tokens: string[] = []

  for (const part of cleaned.split(/\s+/)) {
    if (!part) continue
    if (part.length < 2) continue
    if (STOP_WORDS.has(part)) continue
    // Allow 2-3 char domain acronyms/codes like "fs", "bir", "vat", "hmo", "loa", "sku", "osd", "ear", "q3", "8%"
    if (!seen.has(part)) {
      seen.add(part)
      tokens.push(part)
    }
  }

  return tokens
}

function tokenMatchesText(token: string, normalizedText: string): boolean {
  if (!token || !normalizedText) return false

  return normalizedText.includes(token)
}

function scoreOverlap(queryTokens: string[], text: string): number {
  const normalized = text.toLowerCase().replace(/['’]s\b/g, ' ')
  let hits = 0

  for (const token of queryTokens) {
    if (tokenMatchesText(token, normalized)) hits += 1
  }

  return hits
}

export type MatchBrainQueryInput = {
  rawQuery: string
  askPresets: AskTeamPreset[]
  ownerRules: OwnerRuleItem[]
  learnedMemories: MemoryFact[]
  clientIndex: ClientIndexRecord[]
  alreadyReported: AlreadyReportedItem[]
  ownerRulesLabel?: string
  clientIndexLabel?: string
  defaultRuleIds?: string[]
  defaultMemoryIds?: string[]
}

export function filterApprovedCitations(
  citedLayers: string[],
  learnedMemories: MemoryFact[]
): string[] {
  const learnedTexts = learnedMemories.map(item => item.text.toLowerCase())

  return citedLayers.filter(citation => {
    if (!/^proposed\s+memory\s*:/i.test(citation.trim())) return true
    const detail = citation.replace(/^proposed\s+memory\s*:\s*/i, '').trim().toLowerCase()
    const detailTokens = tokenizeBrainQuery(detail)

    if (detailTokens.length === 0) return false

    return learnedTexts.some(memText => {
      const hits = detailTokens.filter(t => memText.includes(t)).length

      return hits >= Math.min(2, detailTokens.length)
    })
  })
}

export function matchBrainQuery({
  rawQuery,
  askPresets,
  ownerRules,
  learnedMemories,
  clientIndex,
  alreadyReported,
  ownerRulesLabel = 'Owner Rules',
  clientIndexLabel = 'Client Index',
  defaultRuleIds,
  defaultMemoryIds
}: MatchBrainQueryInput): AskTeamPreset {
  const trimmed = rawQuery.trim()
  const queryTokens = tokenizeBrainQuery(trimmed)
  const normalizedQuery = trimmed.toLowerCase()

  if (queryTokens.length === 0) {
    return {
      id: `ask-fallback-${Date.now()}`,
      question: trimmed,
      answeredBy: 'Brain 5-Layer Index (Sample Sandbox)',
      answer: `Checked ${ownerRules.length} ${ownerRulesLabel.toLowerCase()}, ${clientIndex.length} indexed records, and ${learnedMemories.length} learned memories. Enter a specific topic, rule, or account name to search, or pick one of the grounded presets above.`,
      citedLayers: [
        `${ownerRulesLabel} (${ownerRules.length})`,
        `${clientIndexLabel} (${clientIndex.length})`,
        `Learned Memories (${learnedMemories.length})`
      ],
      ruleChecks: ['Zero invented figures', 'Offline sample sandbox']
    }
  }

  const defaultRuleSet = new Set(defaultRuleIds ?? [])
  const defaultMemorySet = new Set(defaultMemoryIds ?? [])

  // Score live rules
  const ruleMatches = ownerRules
    .map(item => {
      const isCustom = defaultRuleIds ? !defaultRuleSet.has(item.id) : false
      const titleScore = scoreOverlap(queryTokens, item.title) * 2
      const bodyScore = scoreOverlap(queryTokens, item.rule)
      const catScore = scoreOverlap(queryTokens, item.category)
      const score = titleScore + bodyScore + catScore

      return { item, score, isCustom, rawHits: scoreOverlap(queryTokens, `${item.title} ${item.rule} ${item.category}`) }
    })
    .filter(entry => entry.rawHits >= 1)
    .sort((a, b) => b.score - a.score || (b.isCustom ? 1 : 0) - (a.isCustom ? 1 : 0))

  // Score live learned memories
  const memoryMatches = learnedMemories
    .map(item => {
      const isCustom = defaultMemoryIds ? !defaultMemorySet.has(item.id) : false
      const rawHits = scoreOverlap(queryTokens, `${item.text} ${item.scope} ${item.sourceRole}`)
      const score = scoreOverlap(queryTokens, item.text) * 2 + scoreOverlap(queryTokens, item.scope)

      return { item, score, isCustom, rawHits }
    })
    .filter(entry => entry.rawHits >= 1)
    .sort((a, b) => b.score - a.score || (b.isCustom ? 1 : 0) - (a.isCustom ? 1 : 0))

  // Score client index
  const clientMatches = clientIndex
    .map(item => {
      const rawHits = scoreOverlap(queryTokens, `${item.name} ${item.tag} ${item.summary} ${item.preference}`)
      const exactName = tokenMatchesText(item.name.toLowerCase(), normalizedQuery)
      const score =
        (exactName ? 5 : 0) +
        scoreOverlap(queryTokens, item.name) * 2 +
        scoreOverlap(queryTokens, `${item.tag} ${item.summary} ${item.preference}`)

      return { item, score, rawHits, exactName }
    })
    .filter(entry => entry.rawHits >= 1 || entry.exactName)
    .sort((a, b) => b.score - a.score)

  // Score already reported log
  const reportedMatches = alreadyReported
    .map(item => {
      const rawHits = scoreOverlap(queryTokens, `${item.eventKey} ${item.summary} ${item.reportedBy}`)
      const exactKey = tokenMatchesText(item.eventKey.toLowerCase(), normalizedQuery)
      const score = (exactKey ? 5 : 0) + rawHits * 1.5

      return { item, score, rawHits, exactKey }
    })
    .filter(entry => entry.rawHits >= 1 || entry.exactKey)
    .sort((a, b) => b.score - a.score)

  // Prioritize newly added / custom user rules or memories when they match cleanly
  const topCustomRule = ruleMatches.find(entry => entry.isCustom && (entry.rawHits >= 2 || entry.rawHits === queryTokens.length))
  const topCustomMemory = memoryMatches.find(entry => entry.isCustom && (entry.rawHits >= 2 || entry.rawHits === queryTokens.length))

  if (topCustomRule || topCustomMemory) {
    const cited: string[] = []
    const snippets: string[] = []

    if (topCustomRule) {
      cited.push(`${ownerRulesLabel}: ${topCustomRule.item.title}`)
      snippets.push(`Rule "${topCustomRule.item.title}": ${topCustomRule.item.rule}`)
    }

    if (topCustomMemory) {
      cited.push(`Learned Memory: ${topCustomMemory.item.scope}`)
      snippets.push(`Remembered fact (${topCustomMemory.item.scope}): ${topCustomMemory.item.text}`)
    }

    return {
      id: `ask-live-${Date.now()}`,
      question: trimmed,
      answeredBy: 'Brain 5-Layer Memory (Live Update)',
      answer: snippets.join(' '),
      citedLayers: cited,
      ruleChecks: ['Grounded in live Brain edits', 'Zero invented figures']
    }
  }

  // Score presets strictly: require >= 2 meaningful token hits OR exact entity/preset question match
  const presetMatches = askPresets
    .map(preset => {
      const qHits = scoreOverlap(queryTokens, preset.question)
      const fullHits = scoreOverlap(queryTokens, `${preset.question} ${preset.answer} ${preset.citedLayers.join(' ')}`)
      const exactQuestion = normalizedQuery === preset.question.toLowerCase().trim()
      const score = (exactQuestion ? 20 : 0) + qHits * 3 + fullHits

      return { preset, qHits, fullHits, exactQuestion, score }
    })
    .filter(entry => entry.exactQuestion || entry.qHits >= 2 || entry.fullHits >= 3)
    .sort((a, b) => b.score - a.score)

  if (presetMatches.length > 0) {
    const bestPreset = presetMatches[0].preset

    return {
      ...bestPreset,
      citedLayers: filterApprovedCitations(bestPreset.citedLayers, learnedMemories)
    }
  }

  // Otherwise compose a grounded answer from live layers
  const cited: string[] = []
  const snippets: string[] = []

  const bestRule = ruleMatches[0]
  const bestMemory = memoryMatches[0]
  const bestClient = clientMatches[0]
  const bestReport = reportedMatches[0]

  if (bestRule && (bestRule.rawHits >= 2 || bestRule.score >= 2)) {
    cited.push(`${ownerRulesLabel}: ${bestRule.item.title}`)
    snippets.push(`Rule "${bestRule.item.title}": ${bestRule.item.rule}`)
  }

  if (bestMemory && (bestMemory.rawHits >= 2 || bestMemory.score >= 2)) {
    cited.push(`Learned Memory: ${bestMemory.item.scope}`)
    snippets.push(`Remembered fact: ${bestMemory.item.text}`)
  }

  if (bestClient && (bestClient.rawHits >= 2 || bestClient.exactName || bestClient.score >= 2)) {
    cited.push(`${clientIndexLabel}: ${bestClient.item.name}`)
    snippets.push(`${bestClient.item.name} (${bestClient.item.tag}): ${bestClient.item.summary}`)
  }

  if (bestReport && (bestReport.rawHits >= 2 || bestReport.exactKey)) {
    cited.push(`Already Reported: ${bestReport.item.eventKey}`)
    snippets.push(`Logged event (${bestReport.item.status}): ${bestReport.item.summary}`)
  }

  if (snippets.length === 0) {
    return {
      id: `ask-fallback-${Date.now()}`,
      question: trimmed,
      answeredBy: 'Brain 5-Layer Index (Sample Sandbox)',
      answer: `Checked ${ownerRules.length} ${ownerRulesLabel.toLowerCase()}, ${clientIndex.length} indexed records, ${alreadyReported.length} logged events, and ${learnedMemories.length} learned memories. No grounded match was found for "${trimmed}" in this offline sample sandbox. Try one of the grounded presets above.`,
      citedLayers: [
        `${ownerRulesLabel} (${ownerRules.length})`,
        `${clientIndexLabel} (${clientIndex.length})`,
        `Learned Memories (${learnedMemories.length})`
      ],
      ruleChecks: ['Zero invented figures', 'Offline sample sandbox']
    }
  }

  return {
    id: `ask-live-${Date.now()}`,
    question: trimmed,
    answeredBy: 'Brain 5-Layer Memory',
    answer: snippets.join(' '),
    citedLayers: cited,
    ruleChecks: ['Grounded in active Brain layers', 'Zero invented figures']
  }
}
