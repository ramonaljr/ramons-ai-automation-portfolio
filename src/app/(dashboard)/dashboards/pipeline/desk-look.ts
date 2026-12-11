'use client'

import { useEffect, useState } from 'react'

import { getSupabase } from '@/lib/supabase'

// Client Desk keeps its wallpaper and glass choices in this browser under 'rv-desk-settings'
// (Settings: wallpaper and glass). Leads & Pipeline reads the same choices so it wears the same look.
const KEY = 'rv-desk-settings'
const PRESETS = new Set(['blossom', 'maple', 'tokyo'])
const ASSET = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+\.(?:jpe?g|png|webp|gif|avif)$/i

type Wall = { kind?: string; id?: string } | null | undefined

type Stored = {
  wall?: Wall
  tint?: string
  frost?: number
  blur?: number
  dim?: number
}

export type DeskLook = {
  wallUrl: string | null
  theme: 'light' | 'dark' | undefined
  style: React.CSSProperties
}

function clamp(value: unknown, min: number, max: number, fallback: number) {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback

  return Math.min(max, Math.max(min, n))
}

function read(): Stored {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || 'null')

    return parsed && typeof parsed === 'object' ? (parsed as Stored) : {}
  } catch {
    return {}
  }
}

async function wallUrlFor(wall: Wall): Promise<string | null> {
  if (!wall || typeof wall.id !== 'string') return null
  if (wall.kind === 'preset' && PRESETS.has(wall.id)) return `/dashboard/media/wall-${wall.id}.jpg`

  if (wall.kind === 'asset' && ASSET.test(wall.id)) {
    const { data } = (await getSupabase()?.storage.from('desk-wallpapers').createSignedUrl(wall.id, 3600)) ?? {}

    return data?.signedUrl ?? null
  }

  return null
}

export function useDeskLook(): DeskLook {
  const [look, setLook] = useState<DeskLook>({ wallUrl: null, theme: undefined, style: {} })

  useEffect(() => {
    let alive = true

    const apply = async () => {
      const s = read()
      const theme = s.tint === 'dark' ? 'dark' : s.tint === 'light' ? 'light' : undefined

      const style = {
        '--frost': String(clamp(s.frost, 0, 100, 62) / 100),
        '--gblur': `${clamp(s.blur, 0, 80, 28)}px`,
        '--wdim': String(clamp(s.dim, 0, 90, 12) / 100)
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

    // A change made on the desk in another tab shows here straight away.
    const onStorage = (event: StorageEvent) => {
      if (event.key === KEY) void apply()
    }

    window.addEventListener('storage', onStorage)

    return () => {
      alive = false
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  return look
}
