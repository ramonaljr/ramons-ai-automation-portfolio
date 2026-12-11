'use client'

import { useEffect, useRef, useState } from 'react'

import Link from 'next/link'

import { getSupabase } from '@/lib/supabase'

// Leads & Pipeline is the first stage of Client Desk, so it wears the desk's own header: the same brand menu,
// the same section pill with Leads first, and the same sign-out button. The other sections live in the desk page.
const SECTIONS = [
  { id: 'overview', label: 'Overview', icon: 'ov' },
  { id: 'projects', label: 'Projects', icon: 'pj' },
  { id: 'playbook', label: 'Playbook', icon: 'pb' },
  { id: 'timeline', label: 'Timeline', icon: 'tl' },
  { id: 'calendar', label: 'Calendar', icon: 'cal' },
  { id: 'board', label: 'Board', icon: 'bd' },
  { id: 'guides', label: 'Guides', icon: 'gd' },
  { id: 'tools', label: 'Tools', icon: 'tk' },
  { id: 'templates', label: 'Templates', icon: 'tp' },
  { id: 'ideas', label: 'Ideas', icon: 'id' }
] as const

const ICONS: Record<string, React.ReactNode> = {
  ld: <path d='M4 5h16l-6 7.5V19l-4 1.5v-8z' />,
  ov: (
    <>
      <rect x='3.5' y='3.5' width='7' height='7' rx='2' />
      <rect x='13.5' y='3.5' width='7' height='7' rx='2' />
      <rect x='3.5' y='13.5' width='7' height='7' rx='2' />
      <rect x='13.5' y='13.5' width='7' height='7' rx='2' />
    </>
  ),
  pj: (
    <path d='M3.5 7.5A2.5 2.5 0 0 1 6 5h3.6l2 2.2H18a2.5 2.5 0 0 1 2.5 2.5v7.8A2.5 2.5 0 0 1 18 20H6a2.5 2.5 0 0 1-2.5-2.5z' />
  ),
  pb: (
    <>
      <rect x='3.5' y='3.5' width='17' height='17' rx='4' />
      <path d='m8 12 3 3 5-6' />
    </>
  ),
  tl: <path d='M4 6h9M8 12h11M6 18h8' />,
  cal: (
    <>
      <rect x='3.5' y='5' width='17' height='15.5' rx='3' />
      <path d='M3.5 10h17M8 3v4M16 3v4' />
    </>
  ),
  bd: (
    <>
      <rect x='3.5' y='4' width='5' height='16' rx='1.6' />
      <rect x='10' y='4' width='5' height='11' rx='1.6' />
      <rect x='16.5' y='4' width='4' height='7' rx='1.6' />
    </>
  ),
  gd: (
    <>
      <path d='M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z' />
      <path d='M4 20.5A2.5 2.5 0 0 0 6.5 21H20' />
    </>
  ),
  tk: (
    <>
      <rect x='5' y='3' width='14' height='18' rx='3' />
      <path d='M8.5 7h7M8.5 11.5h1M12 11.5h1M8.5 15.5h1M12 15.5h1M15.5 15.5v1' />
    </>
  ),
  tp: (
    <>
      <path d='M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z' />
      <path d='M14 3v5h5M9 13h6M9 17h4' />
    </>
  ),
  id: <path d='M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V17h5v-1.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z' />,
  set: (
    <>
      <circle cx='12' cy='12' r='3' />
      <path d='M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z' />
    </>
  ),
  lock: (
    <>
      <rect x='4.5' y='10.5' width='15' height='10' rx='3' />
      <path d='M8 10.5V8a4 4 0 0 1 8 0v2.5' />
    </>
  )
}

function Icon({ name }: { name: string }) {
  return (
    <svg className='cdp-i' viewBox='0 0 24 24' aria-hidden='true'>
      {ICONS[name]}
    </svg>
  )
}

export function DeskHeader() {
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return

    const close = (event: MouseEvent) => {
      if (!menu.current?.contains(event.target as Node)) setOpen(false)
    }

    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }

    document.addEventListener('click', close)
    document.addEventListener('keydown', escape)

    return () => {
      document.removeEventListener('click', close)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return (
    <header className='cdp-top'>
      <div className='cdp-top-wrap'>
        <div className='cdp-brand-menu' ref={menu}>
          <button
            type='button'
            className='cdp-brand'
            aria-haspopup='menu'
            aria-expanded={open}
            aria-controls='cdp-brand-drop'
            onClick={() => setOpen(value => !value)}
          >
            <svg viewBox='0 0 64 64' aria-hidden='true' className='cdp-logo'>
              <rect width='64' height='64' rx='18' fill='#f5ede3' />
              <g fill='none' stroke='#a94838' strokeLinecap='round' strokeLinejoin='round'>
                <path strokeWidth='3.5' d='M17 9H9v8M47 9h8v8M9 47v8h8M55 47v8h-8' />
                <path strokeWidth='4' d='M22 47V18h13c8 0 13 4 13 11 0 6-4 10-11 11l12 9' />
              </g>
              <circle cx='22' cy='18' r='2.6' fill='#d27b61' />
              <circle cx='37' cy='40' r='2.6' fill='#d27b61' />
              <circle cx='49' cy='49' r='2.6' fill='#d27b61' />
            </svg>
            <span className='cdp-brand-txt'>
              <b>Ramon Vallejera Jr.</b>
              <span className='cdp-brand-sub'>
                Client desk
                <svg className='cdp-chev' viewBox='0 0 16 16' aria-hidden='true'>
                  <path d='M4 6l4 4 4-4' />
                </svg>
              </span>
            </span>
          </button>
          {open ? (
            <div className='cdp-brand-drop' id='cdp-brand-drop' role='menu' aria-label='Switch dashboard'>
              <a role='menuitemradio' aria-checked='true' href='/dashboard#overview'>
                <span>
                  <b>Client desk</b>
                  <small>Leads, Projects, Playbook, ROI &amp; Ideas</small>
                </span>
                <span className='cdp-chk' aria-hidden='true'>
                  ✓
                </span>
              </a>
              <Link role='menuitemradio' aria-checked='false' href='/dashboards/mission-control'>
                <span>
                  <b>Mission Control</b>
                  <small>AI organization &amp; operations</small>
                </span>
              </Link>
            </div>
          ) : null}
        </div>

        <div className='cdp-navwrap'>
          <nav className='cdp-nav' aria-label='Sections'>
            <a href='/dashboards/pipeline' aria-current='page' title='Leads & Pipeline'>
              <Icon name='ld' />
              <span className='cdp-lbl'>Leads</span>
            </a>
            {SECTIONS.map(section => (
              <a key={section.id} href={`/dashboard#${section.id}`} title={section.label}>
                <Icon name={section.icon} />
                <span className='cdp-lbl'>{section.label}</span>
              </a>
            ))}
          </nav>
        </div>

        <div className='cdp-acts'>
          <a
            href='/dashboard#overview'
            className='cdp-ibtn'
            aria-label='Wallpaper and glass settings, on Client Desk Overview'
            title='Wallpaper and glass settings (opens Client Desk; the gear there changes this page too)'
          >
            <Icon name='set' />
          </a>
          <Link
            href='/dashboards/mission-control'
            className='cdp-ibtn'
            aria-label='Open Mission Control'
            title='Open Mission Control'
          >
            ⇄
          </Link>
          <button
            type='button'
            className='cdp-ibtn'
            aria-label='Sign out'
            title='Sign out'
            onClick={() => {
              void getSupabase()
                ?.auth.signOut()
                .finally(() => window.location.replace('/login'))
            }}
          >
            <Icon name='lock' />
          </button>
          <span className='cdp-avatar' aria-hidden='true'>
            RV
          </span>
        </div>
      </div>
    </header>
  )
}
