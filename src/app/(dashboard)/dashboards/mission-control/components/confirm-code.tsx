'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'

import { ShieldCheck } from 'lucide-react'

import './confirm-code.css'

/**
 * Big approvals need a confirm code from the server. `requestConfirmCode` shows the code and asks the
 * owner to type it; it resolves with what they typed, or null if they cancel or the code expires.
 */

export type ConfirmRequest = { code: string; expiresAt: number; label: string }

type Pending = ConfirmRequest & { resolve: (typed: string | null) => void }

const EVENT = 'mc-confirm-code'

export function requestConfirmCode(request: ConfirmRequest): Promise<string | null> {
  if (typeof window === 'undefined') return Promise.resolve(null)

  return new Promise(resolve => {
    window.dispatchEvent(new CustomEvent<Pending>(EVENT, { detail: { ...request, resolve } }))
  })
}

export function isConfirmRequest(value: unknown): value is ConfirmRequest {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>

  return (
    typeof v.code === 'string' &&
    /^[A-Z0-9]{6}$/.test(v.code) &&
    typeof v.expiresAt === 'number' &&
    typeof v.label === 'string'
  )
}

export function ConfirmCodeHost() {
  const [pending, setPending] = useState<Pending | null>(null)
  const [typed, setTyped] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const pendingRef = useRef<Pending | null>(null)

  useEffect(() => {
    const onRequest = (event: Event) => {
      pendingRef.current?.resolve(null)
      const detail = (event as CustomEvent<Pending>).detail

      pendingRef.current = detail
      setPending(detail)
      setTyped('')
      setNow(Date.now())
    }

    window.addEventListener(EVENT, onRequest)

    return () => window.removeEventListener(EVENT, onRequest)
  }, [])

  const close = (value: string | null) => {
    pendingRef.current?.resolve(value)
    pendingRef.current = null
    setPending(null)
  }

  // Ticks the countdown, and closes the dialog (as a cancel) once the code has expired.
  useEffect(() => {
    if (!pending) return

    const timer = window.setInterval(() => {
      const t = Date.now()

      setNow(t)

      if (t >= pending.expiresAt) {
        pendingRef.current?.resolve(null)
        pendingRef.current = null
        setPending(null)
      }
    }, 1000)

    return () => window.clearInterval(timer)
  }, [pending])

  if (!pending) return null

  const secondsLeft = Math.max(0, Math.ceil((pending.expiresAt - now) / 1000))
  const matches = typed.trim().toUpperCase() === pending.code

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (matches) close(typed.trim().toUpperCase())
  }

  return (
    <div className='mc-confirm-backdrop' role='presentation' onClick={e => e.target === e.currentTarget && close(null)}>
      <form className='mc-confirm' role='dialog' aria-modal='true' aria-labelledby='mc-confirm-title' onSubmit={submit}>
        <ShieldCheck size={22} aria-hidden='true' />
        <h3 id='mc-confirm-title'>Confirm this approval</h3>
        <p>
          Approving <strong>{pending.label}</strong> sends it out. Type <code>{pending.code}</code> to go ahead. The
          code expires in {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}.
        </p>
        <input
          value={typed}
          onChange={e => setTyped(e.target.value)}
          maxLength={6}
          autoFocus
          autoComplete='off'
          spellCheck={false}
          aria-label='Confirm code'
        />
        <div className='mc-confirm-actions'>
          <button type='button' className='mc-btn-secondary' onClick={() => close(null)}>
            Cancel
          </button>
          <button type='submit' className='mc-btn-primary' disabled={!matches}>
            Approve
          </button>
        </div>
      </form>
    </div>
  )
}

/** Sends an approval; when the server asks for a confirm code, asks the owner and sends it once more. */
export async function postWithConfirm(send: (extra: Record<string, unknown>) => Promise<Response>) {
  let response = await send({})
  let data = (await response.json().catch(() => ({}))) as Record<string, unknown>

  if (response.status === 428 && isConfirmRequest(data.confirm)) {
    const confirm = data.confirm
    const typed = await requestConfirmCode(confirm)

    if (!typed) return { ok: false, data: { error: 'Approval canceled.' } as Record<string, unknown> }
    response = await send({ confirmCode: typed, confirmExpiresAt: confirm.expiresAt })
    data = (await response.json().catch(() => ({}))) as Record<string, unknown>
  }

  return { ok: response.ok, data }
}
