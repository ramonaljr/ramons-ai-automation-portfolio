'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

/**
 * Leads & Pipeline is a tab of Client Desk. The desk (/dashboard) keeps this page loaded in a frame behind its
 * own header, so switching to Leads and back is instant and nothing reloads. Opened on its own, the page goes
 * to that tab of the desk instead.
 */
export const DESK_LEADS_URL = '/dashboard#leads'

// The desk's header height on a wide screen, used until the desk sends the real one.
const FALLBACK_TOP = 76

type DeskMessage = { type?: unknown; top?: unknown; shown?: unknown }

export function framedByDesk(): boolean {
  try {
    return window.parent !== window && window.parent.location.origin === window.location.origin
  } catch {
    return false
  }
}

const noSubscription = () => () => {}

export function useDeskEmbed(onShown: () => void) {
  // False on the server and while hydrating, then whether this page really sits in the desk's frame.
  const ready = useSyncExternalStore(noSubscription, framedByDesk, () => false)
  const [top, setTop] = useState(FALLBACK_TOP)
  const shown = useRef(onShown)

  useEffect(() => {
    shown.current = onShown
  }, [onShown])

  useEffect(() => {
    if (!framedByDesk()) {
      window.location.replace(DESK_LEADS_URL)

      return
    }

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || event.origin !== window.location.origin) return
      const data = event.data as DeskMessage

      if (!data || typeof data !== 'object' || data.type !== 'cd:desk') return

      const next = data.top

      if (typeof next === 'number' && Number.isFinite(next) && next >= 0 && next <= 400) {
        setTop(Math.round(next))
      }

      if (data.shown === true) shown.current()
    }

    window.addEventListener('message', onMessage)
    window.parent.postMessage({ type: 'cd:leads-ready' }, window.location.origin)

    return () => window.removeEventListener('message', onMessage)
  }, [])

  return { ready, top }
}
