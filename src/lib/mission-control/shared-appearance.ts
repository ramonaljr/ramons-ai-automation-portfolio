// One look for both workspaces. Mission Control and the Client Desk read and write the same
// settings: the Desk's public.desk_settings row (owner only), cached in localStorage under the
// Desk's own key. The shape below is the Desk's, so neither app has to translate the other.

export const DESK_SETTINGS_KEY = 'rv-desk-settings'
export const DESK_DEVICE_WALL_KEY = 'rv-desk-wall'
export const WALLPAPER_BUCKET = 'desk-wallpapers'

export const WALL_PRESETS = [
  { id: 'blossom', label: 'Blossom tower' },
  { id: 'maple', label: 'Maple & Fuji' },
  { id: 'tokyo', label: 'Tokyo night' }
] as const

export type WallPreset = (typeof WALL_PRESETS)[number]['id']

export type DeskWall =
  | { kind: 'none' }
  | { kind: 'preset'; id: WallPreset }
  | { kind: 'asset'; id: string }
  | { kind: 'data' }

export type DeskTint = 'light' | 'dark' | 'auto'

export type DeskSettings = {
  wall: DeskWall
  mine: string[]
  tint: DeskTint
  frost: number
  blur: number
  dim: number
  film: boolean
}

// Same defaults and slider ranges as the Desk's settings dialog.
export const DESK_DEFAULTS: DeskSettings = {
  wall: { kind: 'preset', id: 'blossom' },
  mine: [],
  tint: 'light',
  frost: 62,
  blur: 28,
  dim: 12,
  film: false
}

export const RANGES = { frost: [0, 100], blur: [0, 60], dim: [0, 60] } as const

// Uploaded pictures live at <owner uuid>/<uuid>.jpg in the private bucket.
const ASSET_ID = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/i

const clamp = (value: unknown, [min, max]: readonly [number, number], fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback

function parseWall(value: unknown): DeskWall {
  const wall = value as { kind?: unknown; id?: unknown } | null

  if (!wall || typeof wall !== 'object') return DESK_DEFAULTS.wall
  if (wall.kind === 'none' || wall.kind === 'data') return { kind: wall.kind }

  if (wall.kind === 'preset') {
    const preset = WALL_PRESETS.find(option => option.id === wall.id)

    return preset ? { kind: 'preset', id: preset.id } : DESK_DEFAULTS.wall
  }

  if (wall.kind === 'asset' && typeof wall.id === 'string' && ASSET_ID.test(wall.id)) return { kind: 'asset', id: wall.id }

  return DESK_DEFAULTS.wall
}

/** Reads a stored or fetched settings object; anything unknown or out of range falls back to the defaults. */
export function parseDeskSettings(value: unknown): DeskSettings {
  const raw = typeof value === 'string' ? safeJson(value) : value

  if (!raw || typeof raw !== 'object') return DESK_DEFAULTS
  const s = raw as Record<string, unknown>

  return {
    wall: parseWall(s.wall),
    mine: Array.isArray(s.mine) ? s.mine.filter((id): id is string => typeof id === 'string' && ASSET_ID.test(id)).slice(0, 8) : [],
    tint: s.tint === 'dark' || s.tint === 'auto' ? s.tint : 'light',
    frost: clamp(s.frost, RANGES.frost, DESK_DEFAULTS.frost),
    blur: clamp(s.blur, RANGES.blur, DESK_DEFAULTS.blur),
    dim: clamp(s.dim, RANGES.dim, DESK_DEFAULTS.dim),
    film: typeof s.film === 'boolean' ? s.film : DESK_DEFAULTS.film
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** What Mission Control's stylesheet keys on: a preset name, a custom picture, or plain paper. */
export function wallpaperAttr(wall: DeskWall): WallPreset | 'custom' | 'paper' {
  if (wall.kind === 'preset') return wall.id
  if (wall.kind === 'asset' || wall.kind === 'data') return 'custom'

  return 'paper'
}

/** Reset glass, as the Desk's "Reset glass" does: wallpaper and pictures stay. */
export function resetGlass(settings: DeskSettings): DeskSettings {
  const { tint, frost, blur, dim, film } = DESK_DEFAULTS

  return { ...settings, tint, frost, blur, dim, film }
}
