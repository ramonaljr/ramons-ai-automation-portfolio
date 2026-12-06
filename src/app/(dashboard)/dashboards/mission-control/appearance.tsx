'use client'

import { useEffect, useRef, useSyncExternalStore } from 'react'

import { Settings2, X } from 'lucide-react'

const wallpapers = [
  { id: 'blossom', label: 'Blossom' },
  { id: 'tokyo', label: 'Tokyo' },
  { id: 'maple', label: 'Maple' },
  { id: 'paper', label: 'Plain' }
] as const

type Wallpaper = (typeof wallpapers)[number]['id']
type Appearance = { wallpaper: Wallpaper; dim: number; motion: boolean }

const defaults: Appearance = { wallpaper: 'blossom', dim: 14, motion: true }
const storageKey = 'rv-mission-control-appearance'
const updateEvent = 'mc-appearance-updated'
const motionMedia = '(prefers-reduced-motion: reduce)'
let unsavedAppearance: string | undefined

function subscribeAppearance(callback: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === storageKey || event.key === null) callback()
  }

  window.addEventListener('storage', onStorage)
  window.addEventListener(updateEvent, callback)

  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(updateEvent, callback)
  }
}

function storedAppearance() {
  try {
    return unsavedAppearance ?? window.localStorage.getItem(storageKey) ?? ''
  } catch {
    return unsavedAppearance ?? ''
  }
}

function parseAppearance(value: string): Appearance {
  if (!value) return defaults

  try {
    const stored: Partial<Appearance> | null = JSON.parse(value)
    const wallpaper = wallpapers.find(option => option.id === stored?.wallpaper)?.id

    return {
      wallpaper: wallpaper ?? defaults.wallpaper,
      dim:
        typeof stored?.dim === 'number' && Number.isFinite(stored.dim)
          ? Math.max(0, Math.min(60, Math.round(stored.dim)))
          : defaults.dim,
      motion: typeof stored?.motion === 'boolean' ? stored.motion : defaults.motion
    }
  } catch {
    return defaults
  }
}

function saveAppearance(appearance: Appearance) {
  const value = JSON.stringify(appearance)

  try {
    window.localStorage.setItem(storageKey, value)
    unsavedAppearance = undefined
  } catch {
    unsavedAppearance = value
  }

  window.dispatchEvent(new Event(updateEvent))
}

function subscribeMotion(callback: () => void) {
  const media = window.matchMedia(motionMedia)

  media.addEventListener('change', callback)

  return () => media.removeEventListener('change', callback)
}

export function useMissionAppearance() {
  const raw = useSyncExternalStore(subscribeAppearance, storedAppearance, () => '')

  const reducedMotion = useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia(motionMedia).matches,
    () => true
  )

  const appearance = parseAppearance(raw)

  return { appearance, reducedMotion, motionEnabled: appearance.motion && !reducedMotion }
}

export function AppearanceSettings({ appearance, reducedMotion }: { appearance: Appearance; reducedMotion: boolean }) {
  const settings = useRef<HTMLDialogElement>(null)

  function closeSettings() {
    settings.current?.close()
  }

  return (
    <>
      <button
        type='button'
        className='mc-switch'
        aria-label='Appearance settings'
        title='Appearance settings'
        aria-haspopup='dialog'
        onClick={() => settings.current?.showModal()}
      >
        <Settings2 size={18} aria-hidden='true' />
      </button>
      <dialog
        ref={settings}
        className='mc-modal mc-appearance'
        aria-labelledby='mc-appearance-title'
        onClick={event => {
          if (event.target === event.currentTarget) closeSettings()
        }}
      >
        <div className='mc-modal-body'>
          <button
            type='button'
            className='mc-modal-close'
            aria-label='Close appearance settings'
            onClick={closeSettings}
          >
            <X size={19} aria-hidden='true' />
          </button>
          <h2 id='mc-appearance-title'>Wallpaper &amp; motion</h2>
          <fieldset className='mc-wallpaper-picker'>
            <legend>Wallpaper</legend>
            <div className='mc-wallpaper-options'>
              {wallpapers.map(({ id, label }) => (
                <label key={id}>
                  <input
                    type='radio'
                    name='mission-control-wallpaper'
                    value={id}
                    checked={appearance.wallpaper === id}
                    onChange={() => saveAppearance({ ...appearance, wallpaper: id })}
                  />
                  <span className='mc-wallpaper-thumb' data-wallpaper={id} aria-hidden='true' />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className='mc-appearance-control'>
            <span>
              Dim wallpaper <output>{appearance.dim}%</output>
            </span>
            <input
              type='range'
              min={0}
              max={60}
              value={appearance.dim}
              disabled={appearance.wallpaper === 'paper'}
              onChange={event => saveAppearance({ ...appearance, dim: event.currentTarget.valueAsNumber })}
            />
          </label>
          <label className='mc-motion-control'>
            <input
              type='checkbox'
              checked={appearance.motion}
              onChange={event => saveAppearance({ ...appearance, motion: event.currentTarget.checked })}
            />
            <span>Play the blossom film and animate view changes</span>
          </label>
          {reducedMotion && <p className='mc-note'>Your device’s reduced-motion setting takes precedence.</p>}
          <div className='mc-actions'>
            <button type='button' onClick={closeSettings}>
              Done
            </button>
            <button type='button' onClick={() => saveAppearance(defaults)}>
              Reset appearance
            </button>
          </div>
        </div>
      </dialog>
    </>
  )
}

export function BlossomFilm() {
  const video = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const film = video.current

    if (!film) return
    let visible = false

    function syncPlayback() {
      if (!film) return

      if (visible && document.visibilityState === 'visible') {
        void film.play().catch(() => {
          /* The poster covers browsers that block autoplay. */
        })
      } else {
        film.pause()
      }
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting
        syncPlayback()
      },
      { threshold: 0.08 }
    )

    observer.observe(film)
    document.addEventListener('visibilitychange', syncPlayback)

    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', syncPlayback)
      film.pause()
    }
  }, [])

  return (
    <video
      className='mc-hero-film'
      ref={video}
      src='/dashboard/media/blossom.mp4'
      poster='/dashboard/media/blossom-poster.jpg'
      muted
      loop
      playsInline
      preload='none'
      aria-hidden='true'
      disablePictureInPicture
    />
  )
}
