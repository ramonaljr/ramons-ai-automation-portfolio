/**
 * The typed registry of every tool Mission Control can use: the ten agent tools Hermes may call, the
 * connector actions that wait in Approvals, and the Hermes ask itself. The list is code; whether a
 * tool is on lives in the database (mc_tool_switches), so a tool can be switched off without a code
 * change. A switch for a tool that no longer exists is ignored, and a tool with no switch is on.
 */

export type ToolCategory = 'Research' | 'Documents' | 'Tasks' | 'Messages' | 'Money' | 'CRM' | 'Engine'

export type ToolKind = 'agent_tool' | 'connector' | 'engine'

export type ToolDef = {
  id: string
  label: string
  category: ToolCategory
  kind: ToolKind
  what: string
  inputs: string[]
  bestEngine: string
  services: string[]

  /** True when using it sends, posts, signs or spends outside Mission Control. Those always wait in Approvals. */
  sends: boolean

  /** True when approving it needs a confirm code that expires. */
  bigApproval: boolean
}

export type ToolEntry = ToolDef & { enabled: boolean }

export const TOOL_CATEGORIES: ToolCategory[] = ['Engine', 'Research', 'Documents', 'Tasks', 'CRM', 'Messages', 'Money']

const hermes = 'Hermes'

export const TOOL_REGISTRY: ToolDef[] = [
  {
    id: 'hermes_ask',
    label: 'Ask Hermes',
    category: 'Engine',
    kind: 'engine',
    what: 'Sends a question or task to Hermes and streams the answer back into the Hub.',
    inputs: ['Prompt'],
    bestEngine: hermes,
    services: ['Hermes'],
    sends: false,
    bigApproval: false
  },
  {
    id: 'web_fetch',
    label: 'Web fetch',
    category: 'Research',
    kind: 'agent_tool',
    what: 'Reads a public web page so an agent can quote or summarize it.',
    inputs: ['Page address', 'What to look for'],
    bestEngine: hermes,
    services: ['The open web'],
    sends: false,
    bigApproval: false
  },
  {
    id: 'crm_lookup',
    label: 'CRM lookup',
    category: 'CRM',
    kind: 'agent_tool',
    what: 'Looks up a contact or company in the CRM without changing it.',
    inputs: ['Name or company'],
    bestEngine: hermes,
    services: ['Airtable CRM'],
    sends: false,
    bigApproval: false
  },
  {
    id: 'drive_search',
    label: 'Drive search',
    category: 'Documents',
    kind: 'agent_tool',
    what: 'Finds files in Google Drive by name or text.',
    inputs: ['Search words'],
    bestEngine: hermes,
    services: ['Google Drive'],
    sends: false,
    bigApproval: false
  },
  {
    id: 'drive_read',
    label: 'Drive read',
    category: 'Documents',
    kind: 'agent_tool',
    what: 'Reads one Google Drive file so an agent can work from it.',
    inputs: ['File'],
    bestEngine: hermes,
    services: ['Google Drive'],
    sends: false,
    bigApproval: false
  },
  {
    id: 'sheet_read',
    label: 'Sheet read',
    category: 'Documents',
    kind: 'agent_tool',
    what: 'Reads rows from a Google Sheet.',
    inputs: ['Sheet', 'Range'],
    bestEngine: hermes,
    services: ['Google Sheets'],
    sends: false,
    bigApproval: false
  },
  {
    id: 'clickup_task_read',
    label: 'ClickUp task read',
    category: 'Tasks',
    kind: 'agent_tool',
    what: 'Reads a ClickUp task and its checklist.',
    inputs: ['Task'],
    bestEngine: hermes,
    services: ['ClickUp'],
    sends: false,
    bigApproval: false
  },
  {
    id: 'gmail_create_draft',
    label: 'Gmail draft',
    category: 'Messages',
    kind: 'agent_tool',
    what: 'Saves an email as a draft in Gmail. It never sends; you send it yourself.',
    inputs: ['To', 'Subject', 'Body'],
    bestEngine: hermes,
    services: ['Gmail'],
    sends: false,
    bigApproval: false
  },
  {
    id: 'sandbox_sheet_append',
    label: 'Sandbox sheet row',
    category: 'Documents',
    kind: 'agent_tool',
    what: 'Adds a row to a sandbox sheet you can delete.',
    inputs: ['Row values'],
    bestEngine: hermes,
    services: ['Google Sheets (sandbox)'],
    sends: false,
    bigApproval: false
  },
  {
    id: 'sandbox_doc_create',
    label: 'Sandbox doc',
    category: 'Documents',
    kind: 'agent_tool',
    what: 'Creates a doc in a sandbox folder you can delete.',
    inputs: ['Title', 'Content'],
    bestEngine: hermes,
    services: ['Google Docs (sandbox)'],
    sends: false,
    bigApproval: false
  },
  {
    id: 'clickup_comment',
    label: 'ClickUp comment',
    category: 'Tasks',
    kind: 'agent_tool',
    what: 'Adds a comment to a ClickUp task.',
    inputs: ['Task', 'Comment'],
    bestEngine: hermes,
    services: ['ClickUp'],
    sends: true,
    bigApproval: false
  },
  {
    id: 'clickup_kickoff',
    label: 'ClickUp kickoff',
    category: 'Tasks',
    kind: 'connector',
    what: 'Creates a kickoff task with a checklist in ClickUp after you approve it.',
    inputs: ['Title', 'Checklist'],
    bestEngine: 'n8n',
    services: ['ClickUp'],
    sends: true,
    bigApproval: false
  },
  {
    id: 'email_draft',
    label: 'Gmail draft (connector)',
    category: 'Messages',
    kind: 'connector',
    what: 'Saves an approved email as a Gmail draft through n8n.',
    inputs: ['To', 'Subject', 'Body'],
    bestEngine: 'n8n',
    services: ['Gmail'],
    sends: false,
    bigApproval: false
  },
  {
    id: 'invoice_draft',
    label: 'QuickBooks and Stripe invoice',
    category: 'Money',
    kind: 'connector',
    what: 'Creates an invoice in QuickBooks and Stripe after you approve it.',
    inputs: ['Client', 'Line items', 'Amount'],
    bestEngine: 'n8n',
    services: ['QuickBooks', 'Stripe'],
    sends: true,
    bigApproval: true
  },
  {
    id: 'crm_update',
    label: 'Airtable CRM update',
    category: 'CRM',
    kind: 'connector',
    what: 'Updates a contact or deal in Airtable after you approve it.',
    inputs: ['Record', 'Fields'],
    bestEngine: 'n8n',
    services: ['Airtable', 'Apollo'],
    sends: true,
    bigApproval: false
  },
  {
    id: 'drive_artifact',
    label: 'Drive doc or folder',
    category: 'Documents',
    kind: 'connector',
    what: 'Creates a Google Drive doc or folder after you approve it.',
    inputs: ['Name', 'Content'],
    bestEngine: 'n8n',
    services: ['Google Drive'],
    sends: false,
    bigApproval: false
  },
  {
    id: 'sheet_row',
    label: 'Google Sheet row',
    category: 'Documents',
    kind: 'connector',
    what: 'Adds a row to a Google Sheet after you approve it.',
    inputs: ['Sheet', 'Row values'],
    bestEngine: 'n8n',
    services: ['Google Sheets'],
    sends: false,
    bigApproval: false
  },
  {
    id: 'slack_brief',
    label: 'Slack brief',
    category: 'Messages',
    kind: 'connector',
    what: 'Posts a brief or alert to Slack after you approve it.',
    inputs: ['Channel', 'Message'],
    bestEngine: 'n8n',
    services: ['Slack'],
    sends: true,
    bigApproval: false
  },
  {
    id: 'contract_send',
    label: 'PandaDoc contract',
    category: 'Money',
    kind: 'connector',
    what: 'Sends a contract for e-signature through PandaDoc after you approve it.',
    inputs: ['Client', 'Template', 'Terms'],
    bestEngine: 'n8n',
    services: ['PandaDoc'],
    sends: true,
    bigApproval: true
  }
]

const byId = new Map(TOOL_REGISTRY.map(tool => [tool.id, tool]))

export function findTool(id: string): ToolDef | null {
  return byId.get(id) ?? null
}

/** Tool ids whose approval needs a confirm code. */
export function needsConfirmCode(id: string): boolean {
  return byId.get(id)?.bigApproval ?? false
}

/** Reads the switches the database returns. Anything that isn't a boolean for a known tool is ignored. */
export function parseSwitches(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: Record<string, boolean> = {}

  for (const [id, enabled] of Object.entries(value as Record<string, unknown>)) {
    if (byId.has(id) && typeof enabled === 'boolean') out[id] = enabled
  }

  return out
}

export function toolEntries(switches: Record<string, boolean>): ToolEntry[] {
  return TOOL_REGISTRY.map(tool => ({ ...tool, enabled: switches[tool.id] ?? true }))
}

export function isToolEnabled(id: string, switches: Record<string, boolean>): boolean {
  return Object.hasOwn(switches, id) && typeof switches[id] === 'boolean' ? switches[id] : true
}

export function searchTools<T extends ToolDef>(tools: T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)

  if (!words.length) return tools

  return tools.filter(tool => {
    const text = [tool.label, tool.what, tool.category, ...tool.services, tool.bestEngine].join(' ').toLowerCase()

    return words.every(word => text.includes(word))
  })
}

export function groupTools<T extends ToolDef>(tools: T[]): { category: ToolCategory; tools: T[] }[] {
  return TOOL_CATEGORIES.map(category => ({
    category,
    tools: tools.filter(tool => tool.category === category)
  })).filter(group => group.tools.length > 0)
}

export type PaletteItem = {
  id: string
  label: string
  hint: string
  group: 'Pages' | 'Tools' | 'Engines' | 'Actions'
  target: { kind: 'view'; view: string } | { kind: 'tool'; tool: string } | { kind: 'event'; name: string }
}

export function paletteItems(views: { id: string; label: string }[]): PaletteItem[] {
  return [
    ...views.map(view => ({
      id: `view:${view.id}`,
      label: view.label,
      hint: 'Page',
      group: 'Pages' as const,
      target: { kind: 'view' as const, view: view.id }
    })),
    {
      id: 'engine:hermes',
      label: 'Hermes',
      hint: 'Engine · ask a question',
      group: 'Engines',
      target: { kind: 'event', name: 'mc-open-hub' }
    },
    {
      id: 'action:runs',
      label: 'Runs',
      hint: 'Every Hermes run with tokens and USD',
      group: 'Actions',
      target: { kind: 'event', name: 'mc-open-runs' }
    },
    {
      id: 'action:new-mission',
      label: 'New mission',
      hint: 'Start a mission',
      group: 'Actions',
      target: { kind: 'event', name: 'mc-open-create-mission' }
    },
    ...TOOL_REGISTRY.map(tool => ({
      id: `tool:${tool.id}`,
      label: tool.label,
      hint: `${tool.category} · ${tool.services.join(', ')}`,
      group: 'Tools' as const,
      target: { kind: 'tool' as const, tool: tool.id }
    }))
  ]
}

/** Items whose label starts with the query come first, then any item whose label or hint contains it. */
export function matchPalette(items: PaletteItem[], query: string, limit = 12): PaletteItem[] {
  const q = query.trim().toLowerCase()

  if (!q) return items.slice(0, limit)

  const starts = items.filter(item => item.label.toLowerCase().startsWith(q))

  const contains = items.filter(
    item => !starts.includes(item) && `${item.label} ${item.hint}`.toLowerCase().includes(q)
  )

  return [...starts, ...contains].slice(0, limit)
}

/**
 * Agent tools only work once the n8n tools server is attached and policy checks pass.
 * worker.mjs emits `ready` when toolsets, policy, and allowlist checks all pass, and emits
 * `tools_enabled` when a policy check fails. The switch is permission; this is whether it can run.
 */
export function agentToolsConnected(
  profiles: { lastCheck: string | null; toolsOk?: boolean }[] | undefined
): boolean {
  return (profiles ?? []).some(profile => profile.lastCheck === 'ready' && profile.toolsOk !== false)
}
