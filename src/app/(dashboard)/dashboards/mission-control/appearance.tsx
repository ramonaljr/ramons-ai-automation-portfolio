'use client'

import { useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'

import { ImagePlus, Settings2, X } from 'lucide-react'

import {
  DESK_DEFAULTS,
  DESK_DEVICE_WALL_KEY,
  DESK_SETTINGS_KEY,
  RANGES,
  WALL_PRESETS,
  WALLPAPER_BUCKET,
  parseDeskSettings,
  resetGlass,
  wallpaperAttr,
  type DeskSettings,
  type DeskTint,
  type DeskWall
} from '@/lib/mission-control/shared-appearance'
import { getSupabase } from '@/lib/supabase'

import { McToggleSwitch, safeHttpsUrl } from './components/tokari-ui'

/* ---------- shared look: one setting for Mission Control and the Client Desk ----------
   The Desk keeps its look in public.desk_settings (owner only) and caches it in localStorage
   under rv-desk-settings. Mission Control reads and writes that same row and cache, so a change
   in either app shows in the other: at once in another tab, and on every device after a reload. */

type Shared = {
  settings: DeskSettings
  signed: Record<string, string>
  status: 'device' | 'loading' | 'synced' | 'saving' | 'error'
  note: string
}

const serverShared: Shared = { settings: DESK_DEFAULTS, signed: {}, status: 'device', note: '' }
let shared: Shared = serverShared
let started = false
let authListenerBound = false
let ownerId: string | null = null
let storedExtra: Record<string, unknown> = {}
let saveTimer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

function update(patch: Partial<Shared>) {
  shared = { ...shared, ...patch }
  listeners.forEach(listener => listener())
}

function readCache(): DeskSettings {
  try {
    return parseDeskSettings(window.localStorage.getItem(DESK_SETTINGS_KEY))
  } catch {
    return DESK_DEFAULTS
  }
}

function writeCache(settings: DeskSettings) {
  try {
    window.localStorage.setItem(DESK_SETTINGS_KEY, JSON.stringify({ ...storedExtra, ...settings }))
  } catch {
    /* Private mode: the shared row still holds the setting. */
  }
}

async function signPictures(ids: string[]) {
  const supabase = getSupabase()
  const todo = ids.filter(id => !shared.signed[id])

  if (!supabase || todo.length === 0) return
  const { data } = await supabase.storage.from(WALLPAPER_BUCKET).createSignedUrls(todo, 60 * 60 * 24 * 7)
  const signed = { ...shared.signed }

  for (const item of data ?? []) if (item.path && item.signedUrl) signed[item.path] = item.signedUrl
  update({ signed })
}

async function startShared() {
  if (started) return
  started = true
  update({ settings: readCache() })

  // The Desk writes the same cache key, so a change there reaches an open Mission Control tab.
  window.addEventListener('storage', event => {
    if (event.key !== DESK_SETTINGS_KEY && event.key !== null) return
    const settings = readCache()

    update({ settings })
    void signPictures(settings.mine)
  })

  const supabase = getSupabase()

  if (!supabase) return

  if (!authListenerBound) {
    authListenerBound = true
    supabase.auth.onAuthStateChange((event, session) => {
      const nextOwner = session?.user.id ?? null

      if (event === 'SIGNED_OUT' || nextOwner !== ownerId) {
        clearTimeout(saveTimer)
        started = false
        ownerId = nextOwner
        storedExtra = {}
        shared = { ...serverShared, settings: event === 'SIGNED_OUT' ? DESK_DEFAULTS : readCache() }
        listeners.forEach(listener => listener())

        if (nextOwner && event === 'SIGNED_IN') {
          void startShared()
        }
      }
    })
  }

  const { data: auth } = await supabase.auth.getSession()

  ownerId = auth.session?.user.id ?? null
  if (!ownerId) return
  update({ status: 'loading' })
  const { data, error } = await supabase.from('desk_settings').select('data').maybeSingle()

  if (error) {
    update({ status: 'error', note: 'Could not load the shared look; showing this device’s copy.' })

    return
  }

  const stored = (data?.data ?? null) as Record<string, unknown> | null

  storedExtra = stored ?? {}
  const settings = stored ? parseDeskSettings(stored) : shared.settings

  writeCache(settings)
  update({ settings, status: 'synced', note: '' })
  await signPictures(settings.mine)
}

function saveShared(settings: DeskSettings) {
  update({ settings })
  writeCache(settings)
  clearTimeout(saveTimer)

  saveTimer = setTimeout(async () => {
    const supabase = getSupabase()

    if (!supabase || !ownerId) {
      update({ status: 'device', note: 'Saved on this device. Sign in to share it with the Client Desk.' })

      return
    }

    update({ status: 'saving', note: 'Saving…' })

    const { error } = await supabase
      .from('desk_settings')
      .upsert({ owner: ownerId, data: { ...storedExtra, ...settings } }, { onConflict: 'owner' })

    update(
      error
        ? { status: 'error', note: 'Could not save to your account; kept on this device.' }
        : { status: 'synced', note: 'Saved for Mission Control and the Client Desk, on every device.' }
    )
  }, 350)
}

// Same treatment the Desk gives an upload: longest side 2560px, JPEG at 0.86.
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')

  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)

  return new Promise((resolve, reject) =>
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('encode'))), 'image/jpeg', 0.86)
  )
}

async function uploadPicture(file: File) {
  const supabase = getSupabase()

  if (!/^image\//.test(file.type)) return update({ note: 'That file isn’t a picture. Use JPG, PNG or WebP.' })
  if (!supabase || !ownerId) return update({ note: 'Sign in to upload a picture.' })
  update({ note: 'Uploading…' })

  try {
    const path = `${ownerId}/${crypto.randomUUID()}.jpg`

    const { error } = await supabase.storage
      .from(WALLPAPER_BUCKET)
      .upload(path, await shrink(file), { contentType: 'image/jpeg', upsert: false })

    if (error) throw error
    await signPictures([path])
    const current = shared.settings

    saveShared({ ...current, mine: [path, ...current.mine].slice(0, 8), wall: { kind: 'asset', id: path } })
  } catch {
    update({ note: 'The upload failed. Try a smaller JPG or PNG.' })
  }
}

async function deletePicture(id: string) {
  const supabase = getSupabase()

  await supabase?.storage.from(WALLPAPER_BUCKET).remove([id])
  const current = shared.settings
  const wall: DeskWall = current.wall.kind === 'asset' && current.wall.id === id ? { kind: 'none' } : current.wall

  saveShared({ ...current, mine: current.mine.filter(item => item !== id), wall })
}

function subscribeShared(callback: () => void) {
  listeners.add(callback)
  void startShared()

  return () => {
    listeners.delete(callback)
  }
}

// A picture kept only on this device (the Desk's fallback when the cloud upload isn't available).
function deviceWall() {
  try {
    const value = window.localStorage.getItem(DESK_DEVICE_WALL_KEY) ?? ''

    return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value) ? value : ''
  } catch {
    return ''
  }
}

function wallImage(wall: DeskWall, signed: Record<string, string>) {
  if (wall.kind === 'asset') return safeHttpsUrl(signed[wall.id])
  if (wall.kind === 'data') return deviceWall()

  return ''
}

/* ---------- motion: Mission Control's own view animations, per device ---------- */

const motionKey = 'rv-mission-control-appearance'
const motionEvent = 'mc-appearance-updated'
const motionMedia = '(prefers-reduced-motion: reduce)'

function subscribeMotionSetting(callback: () => void) {
  window.addEventListener('storage', callback)
  window.addEventListener(motionEvent, callback)

  return () => {
    window.removeEventListener('storage', callback)
    window.removeEventListener(motionEvent, callback)
  }
}

function storedMotion() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(motionKey) ?? '{}') as { motion?: unknown }

    return typeof stored.motion === 'boolean' ? stored.motion : true
  } catch {
    return true
  }
}

function saveMotion(motion: boolean) {
  try {
    window.localStorage.setItem(motionKey, JSON.stringify({ motion }))
  } catch {
    /* ignore */
  }

  window.dispatchEvent(new Event(motionEvent))
}

function subscribeReducedMotion(callback: () => void) {
  const media = window.matchMedia(motionMedia)

  media.addEventListener('change', callback)

  return () => media.removeEventListener('change', callback)
}

export type MissionAppearance = {
  wallpaper: ReturnType<typeof wallpaperAttr>
  image: string
  tint: DeskTint
  frost: number
  blur: number
  dim: number
  motion: boolean
}

export function useMissionAppearance() {
  const state = useSyncExternalStore(subscribeShared, () => shared, () => serverShared)
  const motion = useSyncExternalStore(subscribeMotionSetting, storedMotion, () => true)

  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(motionMedia).matches,
    () => true
  )

  const { settings } = state
  const image = wallImage(settings.wall, state.signed)
  const kind = wallpaperAttr(settings.wall)

  const appearance: MissionAppearance = {
    // A picture whose link hasn't been signed yet shows plain paper rather than an empty frame.
    wallpaper: kind === 'custom' && !image ? 'paper' : kind,
    image,
    tint: settings.tint,
    frost: settings.frost,
    blur: settings.blur,
    dim: settings.dim,
    motion
  }

  return { appearance, reducedMotion, motionEnabled: motion && !reducedMotion }
}

const TINTS: { id: DeskTint; label: string }[] = [
  { id: 'light', label: 'Frosted light' },
  { id: 'dark', label: 'Smoked dark' },
  { id: 'auto', label: 'Match system' }
]

export function AppearanceControls({
  appearance,
  reducedMotion,
  showActions = false,
  onDone,
  children
}: {
  appearance: MissionAppearance
  reducedMotion: boolean
  showActions?: boolean
  onDone?: () => void
  children?: ReactNode
}) {
  const fileInput = useRef<HTMLInputElement>(null)
  const radioName = useId()
  const state = useSyncExternalStore(subscribeShared, () => shared, () => serverShared)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const current = state.settings
  const wall = current.wall

  function choose(next: DeskWall) {
    saveShared({ ...current, wall: next })
  }

  const isWall = (kind: DeskWall['kind'], id?: string) =>
    wall.kind === kind && (id === undefined || ('id' in wall && wall.id === id))

  return (
    <>
      <p className='mc-note mc-shared-note'>Shared with the Client Desk: a change here changes both.</p>

      <fieldset className='mc-wallpaper-picker'>
        <legend>Wallpaper</legend>
        <div className='mc-wallpaper-options'>
          <label>
            <input
              type='radio'
              name={radioName}
              checked={isWall('none')}
              onChange={() => choose({ kind: 'none' })}
            />
            <span className='mc-wallpaper-thumb' data-wallpaper='paper' aria-hidden='true' />
            <span>Tokari Paper</span>
          </label>
          {WALL_PRESETS.map(({ id, label }) => (
            <label key={id}>
              <input
                type='radio'
                name={radioName}
                checked={isWall('preset', id)}
                onChange={() => choose({ kind: 'preset', id })}
              />
              <span className='mc-wallpaper-thumb' data-wallpaper={id} aria-hidden='true' />
              <span>{label}</span>
            </label>
          ))}
          {current.mine.map((id, index) => {
            const thumbUrl = safeHttpsUrl(state.signed[id])

            return (
              <label key={id} className='mc-wallpaper-mine'>
                <input
                  type='radio'
                  name={radioName}
                  checked={isWall('asset', id)}
                  onChange={() => choose({ kind: 'asset', id })}
                />
                <span
                  className='mc-wallpaper-thumb'
                  aria-hidden='true'
                  style={thumbUrl ? ({ '--mc-wall-thumb': `url("${thumbUrl}")` } as CSSProperties) : undefined}
                />
                <span>Your picture {current.mine.length > 1 ? index + 1 : ''}</span>
                <button
                  type='button'
                  className='mc-wallpaper-delete'
                  aria-label={confirmDelete === id ? 'Confirm: delete this picture for good' : 'Delete this picture'}
                  title={confirmDelete === id ? 'Click again to delete for good' : 'Delete this picture'}
                  onClick={event => {
                    event.preventDefault()

                    if (confirmDelete !== id) {
                      setConfirmDelete(id)

                      return
                    }

                    setConfirmDelete(null)
                    void deletePicture(id)
                  }}
                >
                  {confirmDelete === id ? '✓' : <X size={13} aria-hidden='true' />}
                </button>
              </label>
            )
          })}
          {deviceWall() && (
            <label>
              <input
                type='radio'
                name={radioName}
                checked={isWall('data')}
                onChange={() => choose({ kind: 'data' })}
              />
              <span
                className='mc-wallpaper-thumb'
                aria-hidden='true'
                style={{ '--mc-wall-thumb': `url("${deviceWall()}")` } as CSSProperties}
              />
              <span>This device only</span>
            </label>
          )}
          <button type='button' className='mc-wallpaper-upload' onClick={() => fileInput.current?.click()}>
            <ImagePlus size={20} aria-hidden='true' />
            <span>Upload picture</span>
          </button>
        </div>
        <input
          ref={fileInput}
          type='file'
          accept='image/*'
          hidden
          onChange={event => {
            const file = event.currentTarget.files?.[0]

            event.currentTarget.value = ''
            if (file) void uploadPicture(file)
          }}
        />
      </fieldset>

      <fieldset className='mc-wallpaper-picker'>
        <legend>Glass</legend>
        <div className='mc-tint-seg' role='group' aria-label='Glass tint'>
          {TINTS.map(({ id, label }) => (
            <button
              key={id}
              type='button'
              aria-pressed={current.tint === id}
              onClick={() => saveShared({ ...current, tint: id })}
            >
              {label}
            </button>
          ))}
        </div>
        {(
          [
            ['frost', 'Frost', '%', [68, 92]],
            ['blur', 'Blur', 'px', RANGES.blur],
            ['dim', 'Dim wallpaper', '%', RANGES.dim]
          ] as const
        ).map(([key, label, unit, [min, max]]) => (
          <label key={key} className='mc-appearance-control'>
            <span>
              {label}{' '}
              <output>
                {current[key]}
                {unit}
              </output>
            </span>
            <input
              type='range'
              min={min}
              max={max}
              value={current[key]}
              disabled={key === 'dim' && appearance.wallpaper === 'paper'}
              onChange={event => saveShared({ ...current, [key]: event.currentTarget.valueAsNumber })}
            />
          </label>
        ))}
      </fieldset>

      <div className='mc-motion-control'>
        <McToggleSwitch
          checked={appearance.motion}
          onChange={saveMotion}
          label='Animate view changes (this device)'
        />
      </div>
      {reducedMotion && <p className='mc-note'>Your device’s reduced-motion setting takes precedence.</p>}
      {children && <div className='mc-settings-extra'>{children}</div>}
      <div className='mc-actions'>
        <p className='mc-note' role='status'>
          {state.note || (state.status === 'synced' ? 'Shared with the Client Desk' : 'Saved on this device')}
        </p>
        <button type='button' onClick={() => saveShared(resetGlass(current))}>
          Reset glass
        </button>
        {showActions && onDone && (
          <button type='button' onClick={onDone}>
            Done
          </button>
        )}
      </div>
    </>
  )
}

export function AppearanceSettings({
  appearance,
  reducedMotion,
  open,
  onOpenChange,
  title = 'Wallpaper & glass',
  children
}: {
  appearance: MissionAppearance
  reducedMotion: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  title?: string
  children?: ReactNode
}) {
  const settings = useRef<HTMLDialogElement>(null)
  const [internalOpen, setInternalOpen] = useState(false)
  const isOpen = open ?? internalOpen

  useEffect(() => {
    const dialog = settings.current

    if (!dialog) return
    if (isOpen && !dialog.open) dialog.showModal()
    else if (!isOpen && dialog.open) dialog.close()
  }, [isOpen])

  function openSettings() {
    setInternalOpen(true)
    onOpenChange?.(true)
  }

  function closeSettings() {
    setInternalOpen(false)
    settings.current?.close()
    onOpenChange?.(false)
  }

  return (
    <>
      <button
        type='button'
        className='mc-switch'
        aria-label='Settings'
        title='Settings'
        aria-haspopup='dialog'
        aria-expanded={isOpen}
        onClick={openSettings}
      >
        <Settings2 size={18} aria-hidden='true' />
      </button>
      {isOpen && (
        <dialog
          ref={settings}
          className='mc-modal mc-appearance'
          aria-labelledby='mc-appearance-title'
          onClose={closeSettings}
          onClick={event => {
            if (event.target === event.currentTarget) closeSettings()
          }}
        >
          <div className='mc-modal-body'>
            <button type='button' className='mc-modal-close' aria-label='Close settings' onClick={closeSettings}>
              <X size={19} aria-hidden='true' />
            </button>
            <h2 id='mc-appearance-title'>{title}</h2>
            <AppearanceControls
              appearance={appearance}
              reducedMotion={reducedMotion}
              showActions
              onDone={closeSettings}
            >
              {children}
            </AppearanceControls>
          </div>
        </dialog>
      )}
    </>
  )
}
