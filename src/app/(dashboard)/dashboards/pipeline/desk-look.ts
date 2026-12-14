'use client'

import { useEffect, useState } from 'react'

import {
  DESK_DEFAULTS,
  DESK_DEVICE_WALL_KEY,
  DESK_SETTINGS_KEY,
  WALLPAPER_BUCKET,
  parseDeskSettings,
  wallpaperAttr,
  type DeskSettings,
  type DeskWall
} from '@/lib/mission-control/shared-appearance'
import { getSupabase } from '@/lib/supabase'

// Client Desk keeps its wallpaper and glass choices in this browser under DESK_SETTINGS_KEY
// (Settings: wallpaper and glass). Leads & Pipeline reads the same choices so it wears the same look.
export type DeskLook = {
  wallUrl: string | null
  theme: 'light' | 'dark' | undefined
  style: React.CSSProperties
}

function readSettings(): DeskSettings {
  try {
    return parseDeskSettings(window.localStorage.getItem(DESK_SETTINGS_KEY))
  } catch {
    return DESK_DEFAULTS
  }
}

function deviceWallUrl(): string | null {
  try {
    const value = window.localStorage.getItem(DESK_DEVICE_WALL_KEY) ?? ''

    return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value) ? value : null
  } catch {
    return null
  }
}

async function wallUrlFor(wall: DeskWall): Promise<string | null> {
  if (wallpaperAttr(wall) === 'paper') return null
  if (wall.kind === 'preset') return `/dashboard/media/wall-${wall.id}.jpg`
  if (wall.kind === 'data') return deviceWallUrl()

  if (wall.kind === 'asset') {
    const { data } = (await getSupabase()?.storage.from(WALLPAPER_BUCKET).createSignedUrl(wall.id, 3600)) ?? {}

    return data?.signedUrl ?? null
  }

  return null
}

export function useDeskLook(): DeskLook {
  const [look, setLook] = useState<DeskLook>({ wallUrl: null, theme: undefined, style: {} })

  useEffect(() => {
    let alive = true

    const apply = async () => {
      const s = readSettings()
      const theme = s.tint === 'dark' ? 'dark' : s.tint === 'light' ? 'light' : undefined

      const style = {
        '--frost': String(s.frost / 100),
        '--gblur': `${s.blur}px`,
        '--wdim': String(s.dim / 100)
      } as React.CSSProperties

      let wallUrl: string | null = null

      try {
        wallUrl = await wallUrlFor(s.wall)
      } catch {
        wallUrl = null
      }

      if (alive) setLook({ wallUrl, theme, style })
    }

    void apply()

    // A change made on the desk or in Mission Control shows here straight away.
    const onStorage = (event: StorageEvent) => {
      if (event.key === DESK_SETTINGS_KEY || event.key === DESK_DEVICE_WALL_KEY || event.key === null) void apply()
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') void apply()
    }

    window.addEventListener('storage', onStorage)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      alive = false
      window.removeEventListener('storage', onStorage)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return look
}
