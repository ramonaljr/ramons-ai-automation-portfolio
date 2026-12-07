'use client'

import type { ReactNode } from 'react'

type CharacterSpec = {
  bg: string
  skin: string
  skinShadow: string
  hair: string
  hairHighlight: string
  eye: string
  outfit: string
  collar: string
  accent: string
  hairStyle: 'swept' | 'twintails' | 'spiky' | 'bob' | 'parted' | 'wavy' | 'curly' | 'tousled' | 'ponytail' | 'cropped'
  accessory?: 'rect-glasses' | 'round-glasses' | 'half-glasses' | 'tech-glasses' | 'headset' | 'earpiece' | 'hairpin' | 'ribbon' | 'clip'
  smile?: 'calm' | 'bright' | 'grin' | 'steady'
}

const CHARACTERS: Record<string, CharacterSpec> = {
  nash: {
    bg: '#F6E7D4',
    skin: '#FBE0CE',
    skinShadow: '#E8BFA7',
    hair: '#1E293B',
    hairHighlight: '#475569',
    eye: '#1E293B',
    outfit: '#262C38',
    collar: '#FFF9F0',
    accent: '#D97706',
    hairStyle: 'swept',
    accessory: 'rect-glasses',
    smile: 'calm'
  },
  miku: {
    bg: '#D8F3F0',
    skin: '#FCE4D6',
    skinShadow: '#E9C2AE',
    hair: '#14B8A6',
    hairHighlight: '#5EEAD4',
    eye: '#0F766E',
    outfit: '#334155',
    collar: '#F8FAFC',
    accent: '#22D3EE',
    hairStyle: 'twintails',
    accessory: 'ribbon',
    smile: 'bright'
  },
  'sales-revenue-ops': {
    bg: '#FCE3D8',
    skin: '#F6D0B8',
    skinShadow: '#DFAC8F',
    hair: '#7C3A21',
    hairHighlight: '#B45309',
    eye: '#451A03',
    outfit: '#C2410C',
    collar: '#FFF7ED',
    accent: '#F97316',
    hairStyle: 'spiky',
    accessory: 'headset',
    smile: 'grin'
  },
  'delivery-client-ops': {
    bg: '#DCF3E6',
    skin: '#FADAC6',
    skinShadow: '#E4B79D',
    hair: '#3E2A22',
    hairHighlight: '#6D4C3D',
    eye: '#166534',
    outfit: '#15803D',
    collar: '#F0FDF4',
    accent: '#34D399',
    hairStyle: 'bob',
    accessory: 'clip',
    smile: 'bright'
  },
  'finance-back-office': {
    bg: '#E4E6FA',
    skin: '#FCE2D2',
    skinShadow: '#E5BFAA',
    hair: '#475569',
    hairHighlight: '#94A3B8',
    eye: '#312E81',
    outfit: '#1E293B',
    collar: '#FFFFFF',
    accent: '#6366F1',
    hairStyle: 'parted',
    accessory: 'round-glasses',
    smile: 'steady'
  },
  marketing: {
    bg: '#FBE1EC',
    skin: '#FBE0CF',
    skinShadow: '#E5B9A2',
    hair: '#9D3B5E',
    hairHighlight: '#DB2777',
    eye: '#831843',
    outfit: '#BE185D',
    collar: '#FFF1F2',
    accent: '#FBBF24',
    hairStyle: 'wavy',
    accessory: 'hairpin',
    smile: 'bright'
  },
  'client-success': {
    bg: '#FDF0D1',
    skin: '#E8B896',
    skinShadow: '#CC946E',
    hair: '#3B261D',
    hairHighlight: '#6B4433',
    eye: '#422006',
    outfit: '#0F766E',
    collar: '#FEFCE8',
    accent: '#F59E0B',
    hairStyle: 'curly',
    accessory: 'headset',
    smile: 'grin'
  },
  'engineering-data': {
    bg: '#DCEEFF',
    skin: '#F9DEC9',
    skinShadow: '#E2B99D',
    hair: '#1E3A5F',
    hairHighlight: '#3B82F6',
    eye: '#0369A1',
    outfit: '#1E293B',
    collar: '#334155',
    accent: '#38BDF8',
    hairStyle: 'tousled',
    accessory: 'tech-glasses',
    smile: 'calm'
  },
  qa: {
    bg: '#EDE3FB',
    skin: '#FBE2D4',
    skinShadow: '#E3BDA9',
    hair: '#31234A',
    hairHighlight: '#6D28D9',
    eye: '#4C1D95',
    outfit: '#4C1D95',
    collar: '#FAF5FF',
    accent: '#A78BFA',
    hairStyle: 'ponytail',
    accessory: 'half-glasses',
    smile: 'steady'
  },
  operations: {
    bg: '#ECE8D9',
    skin: '#F1C8AC',
    skinShadow: '#D5A282',
    hair: '#2E2924',
    hairHighlight: '#57534E',
    eye: '#3F6212',
    outfit: '#3F4E2C',
    collar: '#F5F5F4',
    accent: '#84CC16',
    hairStyle: 'cropped',
    accessory: 'earpiece',
    smile: 'steady'
  }
}

const FALLBACK_CHARACTER: CharacterSpec = {
  bg: '#EAE6DF',
  skin: '#FADAC6',
  skinShadow: '#E4B79D',
  hair: '#334155',
  hairHighlight: '#64748B',
  eye: '#1E293B',
  outfit: '#475569',
  collar: '#F8FAFC',
  accent: '#94A3B8',
  hairStyle: 'bob',
  smile: 'calm'
}

function renderHairBack(spec: CharacterSpec): ReactNode {
  switch (spec.hairStyle) {
    case 'twintails':
      return (
        <g>
          <path d='M16 26 C8 32, 7 48, 12 58 L20 52 C18 42, 19 32, 22 26 Z' fill={spec.hair} />
          <path d='M48 26 C56 32, 57 48, 52 58 L44 52 C46 42, 45 32, 42 26 Z' fill={spec.hair} />
          <circle cx='18' cy='25' r='2.8' fill={spec.outfit} />
          <circle cx='46' cy='25' r='2.8' fill={spec.outfit} />
          <path d='M16 23 C16 12, 48 12, 48 23 L48 36 L16 36 Z' fill={spec.hair} />
        </g>
      )
    case 'wavy':
      return (
        <path
          d='M14 28 C12 14, 52 14, 50 28 C53 38, 52 49, 47 54 L17 54 C12 49, 11 38, 14 28 Z'
          fill={spec.hair}
        />
      )
    case 'bob':
      return (
        <path
          d='M15 28 C15 12, 49 12, 49 28 L50 45 C47 48, 44 47, 42 45 L22 45 C20 47, 17 48, 14 45 Z'
          fill={spec.hair}
        />
      )
    case 'curly':
      return (
        <g fill={spec.hair}>
          <circle cx='17' cy='25' r='7' />
          <circle cx='47' cy='25' r='7' />
          <circle cx='21' cy='17' r='7' />
          <circle cx='32' cy='14' r='8' />
          <circle cx='43' cy='17' r='7' />
          <circle cx='16' cy='34' r='5.5' />
          <circle cx='48' cy='34' r='5.5' />
        </g>
      )
    case 'ponytail':
      return (
        <g>
          <path d='M38 14 C50 14, 54 28, 49 42 C46 34, 44 26, 36 22 Z' fill={spec.hair} />
          <circle cx='40' cy='16' r='2.6' fill={spec.accent} />
          <path d='M16 28 C16 12, 48 12, 48 28 L47 36 L17 36 Z' fill={spec.hair} />
        </g>
      )
    default:
      return <path d='M16 29 C16 12, 48 12, 48 29 L47 37 L17 37 Z' fill={spec.hair} />
  }
}

function renderHairFront(spec: CharacterSpec): ReactNode {
  switch (spec.hairStyle) {
    case 'swept':
      return (
        <g>
          <path
            d='M15 27 C15 13, 49 12, 49 27 C45 22, 39 19, 31 20 C24 21, 19 24, 15 27 Z'
            fill={spec.hair}
          />
          <path d='M25 18 C31 15, 38 15, 43 18' stroke={spec.hairHighlight} strokeWidth='1.8' strokeLinecap='round' fill='none' />
        </g>
      )
    case 'twintails':
      return (
        <g>
          <path
            d='M16 26 C18 14, 46 14, 48 26 L44 22 L38 27 L33 21 L28 27 L21 22 Z'
            fill={spec.hair}
          />
          <path d='M23 18 C29 16, 35 16, 41 18' stroke={spec.hairHighlight} strokeWidth='1.6' strokeLinecap='round' fill='none' />
        </g>
      )
    case 'spiky':
      return (
        <path
          d='M15 27 L19 15 L25 19 L31 11 L37 18 L44 13 L49 26 L43 22 L36 26 L31 20 L24 26 L19 22 Z'
          fill={spec.hair}
        />
      )
    case 'bob':
      return (
        <path
          d='M15 28 C16 13, 48 13, 49 28 C44 23, 38 22, 32 24 C26 22, 20 23, 15 28 Z'
          fill={spec.hair}
        />
      )
    case 'parted':
      return (
        <path
          d='M16 28 C16 13, 48 13, 48 28 C43 21, 36 18, 28 21 C22 23, 18 26, 16 28 Z'
          fill={spec.hair}
        />
      )
    case 'wavy':
      return (
        <path
          d='M15 28 C17 14, 47 14, 49 28 C43 24, 37 21, 31 24 C24 26, 19 24, 15 28 Z'
          fill={spec.hair}
        />
      )
    case 'curly':
      return (
        <g fill={spec.hair}>
          <circle cx='22' cy='21' r='4.8' />
          <circle cx='30' cy='19' r='5' />
          <circle cx='38' cy='20' r='4.8' />
          <circle cx='44' cy='23' r='4' />
        </g>
      )
    case 'tousled':
      return (
        <path
          d='M15 28 C16 14, 48 13, 49 28 L43 24 L37 28 L31 22 L25 28 L19 23 Z'
          fill={spec.hair}
        />
      )
    case 'ponytail':
      return (
        <path
          d='M16 27 C17 14, 47 14, 48 27 C42 20, 35 19, 28 22 C23 24, 19 25, 16 27 Z'
          fill={spec.hair}
        />
      )
    case 'cropped':
      return (
        <path
          d='M16 26 C17 14, 47 14, 48 26 C42 20, 22 20, 16 26 Z'
          fill={spec.hair}
        />
      )
  }
}

function renderAccessory(spec: CharacterSpec): ReactNode {
  switch (spec.accessory) {
    case 'rect-glasses':
      return (
        <g stroke='#1E293B' strokeWidth='1.5' fill='rgba(255,255,255,0.22)'>
          <rect x='20.5' y='28.5' width='9.5' height='6.5' rx='1.8' />
          <rect x='34' y='28.5' width='9.5' height='6.5' rx='1.8' />
          <line x1='30' y1='31.5' x2='34' y2='31.5' />
        </g>
      )
    case 'round-glasses':
      return (
        <g stroke='#334155' strokeWidth='1.4' fill='rgba(255,255,255,0.2)'>
          <circle cx='25' cy='31.5' r='4.4' />
          <circle cx='39' cy='31.5' r='4.4' />
          <line x1='29.4' y1='31.5' x2='34.6' y2='31.5' />
        </g>
      )
    case 'half-glasses':
      return (
        <g stroke='#4C1D95' strokeWidth='1.4' fill='none'>
          <path d='M20.5 31.5 L29.5 31.5 L28.5 35.2 L21.5 35.2 Z' fill='rgba(255,255,255,0.22)' />
          <path d='M34.5 31.5 L43.5 31.5 L42.5 35.2 L35.5 35.2 Z' fill='rgba(255,255,255,0.22)' />
          <line x1='29.5' y1='31.5' x2='34.5' y2='31.5' />
        </g>
      )
    case 'tech-glasses':
      return (
        <g stroke='#0284C7' strokeWidth='1.4' fill='rgba(56,189,248,0.2)'>
          <rect x='20' y='28.5' width='10' height='6' rx='2' />
          <rect x='34' y='28.5' width='10' height='6' rx='2' />
          <line x1='30' y1='31' x2='34' y2='31' />
        </g>
      )
    case 'headset':
      return (
        <g>
          <path d='M16 32 C16 19, 48 19, 48 32' stroke='#1E293B' strokeWidth='2' fill='none' />
          <rect x='13.5' y='29' width='4' height='8' rx='2' fill='#1E293B' />
          <rect x='46.5' y='29' width='4' height='8' rx='2' fill='#1E293B' />
          <path d='M16 36 C18 41, 24 42, 28 41' stroke='#1E293B' strokeWidth='1.5' fill='none' strokeLinecap='round' />
          <circle cx='28.5' cy='41' r='1.4' fill={spec.accent} />
        </g>
      )
    case 'earpiece':
      return (
        <g>
          <rect x='45.5' y='30' width='3.8' height='6.5' rx='1.8' fill='#1E293B' />
          <circle cx='47.4' cy='33.2' r='1' fill={spec.accent} />
        </g>
      )
    case 'hairpin':
      return (
        <g>
          <rect x='39' y='20' width='6.5' height='2.2' rx='1.1' fill={spec.accent} transform='rotate(-14 42 21)' />
        </g>
      )
    case 'clip':
      return <rect x='19' y='21' width='5.5' height='2' rx='1' fill={spec.accent} transform='rotate(12 22 22)' />
    case 'ribbon':
      return (
        <g fill={spec.accent}>
          <polygon points='32,51 26,47 26,55' />
          <polygon points='32,51 38,47 38,55' />
          <circle cx='32' cy='51' r='2' fill={spec.outfit} />
        </g>
      )
    default:
      return null
  }
}

function renderMouth(spec: CharacterSpec): ReactNode {
  switch (spec.smile) {
    case 'bright':
      return <path d='M28.5 39.5 Q32 43 35.5 39.5' stroke='#9A4A42' strokeWidth='1.7' strokeLinecap='round' fill='none' />
    case 'grin':
      return (
        <path
          d='M28 39 Q32 43.5 36 39 Z'
          fill='#FFFFFF'
          stroke='#9A4A42'
          strokeWidth='1.3'
          strokeLinejoin='round'
        />
      )
    case 'steady':
      return <path d='M29 40 Q32 41.2 35 40' stroke='#8C4A42' strokeWidth='1.6' strokeLinecap='round' fill='none' />
    default:
      return <path d='M29 39.5 Q32 42 35 39.5' stroke='#8C4A42' strokeWidth='1.6' strokeLinecap='round' fill='none' />
  }
}

export function AgentAvatar({
  id,
  name,
  size = 38,
  className = ''
}: {
  id: string
  name?: string
  size?: number
  className?: string
}) {
  const spec = CHARACTERS[id] ?? FALLBACK_CHARACTER

  return (
    <span
      className={className}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        borderRadius: Math.max(8, Math.round(size * 0.28)),
        overflow: 'hidden',
        flexShrink: 0,
        backgroundColor: spec.bg,
        boxShadow: 'inset 0 0 0 1px rgba(15, 23, 42, 0.08)'
      }}
      aria-hidden={name ? undefined : true}
      title={name}
    >
      <svg viewBox='0 0 64 64' width={size} height={size} role={name ? 'img' : undefined} aria-label={name ? `${name} avatar` : undefined}>
        <rect width='64' height='64' fill={spec.bg} />
        <circle cx='32' cy='30' r='24' fill='rgba(255,255,255,0.28)' />

        {/* Back hair layer */}
        {renderHairBack(spec)}

        {/* Shoulders & outfit */}
        <path d='M12 64 C13 50, 22 46, 32 46 C42 46, 51 50, 52 64 Z' fill={spec.outfit} />
        <path d='M24 47 L32 56 L40 47 Z' fill={spec.collar} />
        <path d='M30.5 52 L33.5 52 L32.8 64 L31.2 64 Z' fill={spec.accent} />

        {/* Neck */}
        <rect x='27.5' y='41' width='9' height='8' rx='4' fill={spec.skinShadow} />

        {/* Ears */}
        <circle cx='18.5' cy='33' r='3.3' fill={spec.skin} />
        <circle cx='45.5' cy='33' r='3.3' fill={spec.skin} />

        {/* Head */}
        <path
          d='M19 28 C19 18, 45 18, 45 28 C45 38, 40 44, 32 44 C24 44, 19 38, 19 28 Z'
          fill={spec.skin}
        />

        {/* Soft anime cheek blush */}
        <ellipse cx='23.5' cy='36.5' rx='2.6' ry='1.4' fill='#F472B6' opacity='0.28' />
        <ellipse cx='40.5' cy='36.5' rx='2.6' ry='1.4' fill='#F472B6' opacity='0.28' />

        {/* Expressive anime eyes with catchlights */}
        <g>
          <ellipse cx='25.5' cy='31.5' rx='2.5' ry='3.1' fill={spec.eye} />
          <ellipse cx='38.5' cy='31.5' rx='2.5' ry='3.1' fill={spec.eye} />
          <circle cx='24.6' cy='30.3' r='0.95' fill='#FFFFFF' />
          <circle cx='37.6' cy='30.3' r='0.95' fill='#FFFFFF' />
          <circle cx='26.3' cy='32.6' r='0.5' fill='#FFFFFF' opacity='0.8' />
          <circle cx='39.3' cy='32.6' r='0.5' fill='#FFFFFF' opacity='0.8' />
          <path d='M22.5 27.6 Q25.5 26.2 28.5 27.6' stroke={spec.hair} strokeWidth='1.3' strokeLinecap='round' fill='none' />
          <path d='M35.5 27.6 Q38.5 26.2 41.5 27.6' stroke={spec.hair} strokeWidth='1.3' strokeLinecap='round' fill='none' />
        </g>

        {/* Subtle nose & mouth */}
        <path d='M31.7 35.2 L32.3 36.2' stroke={spec.skinShadow} strokeWidth='1.2' strokeLinecap='round' />
        {renderMouth(spec)}

        {/* Front bangs */}
        {renderHairFront(spec)}

        {/* Signature accessory */}
        {renderAccessory(spec)}
      </svg>
    </span>
  )
}
