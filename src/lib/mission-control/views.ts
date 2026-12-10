export const VIEWS = ['overview', 'agents', 'tasks', 'schedule', 'content', 'console', 'subscriptions', 'suite'] as const
export type View = (typeof VIEWS)[number]

// Links and events written before the AgentOS layout still name the old views.
const legacy: Record<string, View> = {
  today: 'overview',
  brief: 'overview',
  activity: 'overview',
  missions: 'tasks',
  timeline: 'tasks',
  approvals: 'tasks',
  board: 'tasks',
  map: 'agents',
  settings: 'schedule',
  rhythms: 'schedule',
  library: 'content',
  terminal: 'console',
  swarms: 'console',
  subs: 'subscriptions',
  spend: 'subscriptions',
  products: 'suite',
  launch: 'suite'
}

export function parseView(value: string | null | undefined): View {
  const name = (value ?? '').replace(/^#/, '')

  if ((VIEWS as readonly string[]).includes(name)) return name as View

  return Object.hasOwn(legacy, name) ? legacy[name] : 'overview'
}
