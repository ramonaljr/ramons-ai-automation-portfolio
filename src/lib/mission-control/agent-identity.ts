// Agent names and positions. The registry (mc_agents) is the source of truth; this file only knows
// the original default names, so a roster read before the naming migration (20261211000800) still
// shows the new names, and a name the owner chose is never replaced.

export type AgentIdentity = { name: string; position: string }

// slug -> [default name before the naming migration, new name, position]
const IDENTITIES: Record<string, [string, string, string]> = {
  nash: ['Nash', 'Nash', 'Chief of Staff'],
  miku: ['Miku', 'Miku', 'Orchestrator'],
  'sales-revenue-ops': ['Sales & Revenue Ops', 'Nami', 'Sales & Revenue Ops'],
  'delivery-client-ops': ['Delivery & Client Ops', 'Eren', 'Delivery & Client Ops'],
  'finance-back-office': ['Finance & Back Office', 'Mikasa', 'Finance & Back Office'],
  marketing: ['Marketing', 'Gojo', 'Marketing'],
  'client-success': ['Client Success', 'Luffy', 'Client Success'],
  'engineering-data': ['Engineering & Data', 'Hange', 'Engineering & Data'],
  qa: ['QA', 'Levi', 'QA'],
  operations: ['Operations', 'Erwin', 'Operations'],
  't-1': ['Task agent 1', 'Kurono', 'Task Agent'],
  't-2': ['Task agent 2', 'Kato', 'Task Agent'],
  't-3': ['Task agent 3', 'Reika', 'Task Agent'],
  't-4': ['Task agent 4', 'Nishi', 'Task Agent']
}

// Miku's old department label; the migration renames it to her position.
const LEGACY_DEPARTMENTS: Record<string, string> = { miku: 'Executive Office' }

/** The name to show: the new name while the registry still holds the original default. */
export function agentName(slug: string, displayName: string): string {
  const identity = Object.hasOwn(IDENTITIES, slug) ? IDENTITIES[slug] : null

  return identity && displayName === identity[0] ? identity[1] : displayName
}

/** The department to keep: Miku's legacy "Executive Office" becomes "Orchestrator". */
export function agentDepartment(slug: string, department: string): string {
  return Object.hasOwn(LEGACY_DEPARTMENTS, slug) && LEGACY_DEPARTMENTS[slug] === department
    ? IDENTITIES[slug][2]
    : department
}

/** The position shown after the name ("Nash, Chief of Staff"). Falls back to the department. */
export function agentPosition(slug: string, department?: string | null): string {
  if (Object.hasOwn(IDENTITIES, slug)) return IDENTITIES[slug][2]
  if (/^t-\d+$/.test(slug)) return 'Task Agent'

  return department ? agentDepartment(slug, department) : ''
}

/** Default label for an agent id when no roster row is available. */
export function defaultAgentName(slug: string): string | null {
  return Object.hasOwn(IDENTITIES, slug) ? IDENTITIES[slug][1] : null
}

/** "Nash, Chief of Staff" */
export function agentTitle(slug: string, name: string, department?: string | null): string {
  const position = agentPosition(slug, department)

  return position && position !== name ? `${name}, ${position}` : name
}
