export const VIEWS = ['today', 'missions', 'agents', 'settings'] as const
export type View = (typeof VIEWS)[number]

// Links and events written before the Command deck still name the old seven views.
const legacy: Record<string, View> = {
  brief: 'today',
  activity: 'today',
  map: 'agents',
  board: 'agents',
  timeline: 'missions',
  approvals: 'missions'
}

export function parseView(value: string | null | undefined): View {
  const name = (value ?? '').replace(/^#/, '')

  if ((VIEWS as readonly string[]).includes(name)) return name as View

  return Object.hasOwn(legacy, name) ? legacy[name] : 'today'
}
