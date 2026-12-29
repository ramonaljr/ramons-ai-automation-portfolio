import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { NextConfig } from 'next'

/**
 * Retired case-study URLs, so indexed or already-shared links still resolve.
 *
 * Two generations: slugs carried over from the template this site was built
 * on, and the six demo projects replaced by real n8n builds. Each points at
 * the live project closest to what it described, or at the work section when
 * nothing is close. Targets are final pages, never another retired slug.
 *
 * Permanent, so search engines transfer rather than keeping both.
 */
const WORK = '/#portfolio'

const RETIRED_CASE_STUDIES: Record<string, string> = {
  // Template slugs.
  'building-a-perfect-design-system-from-zero': '/case-study/ai-invoice-processing-approval',
  'launching-a-marketing-site-in-5-days': WORK,
  'prototyping-an-onboarding-flow-that-actually-converts': '/case-study/hotel-employee-onboarding',
  'redesigning-the-core-dashboard-of-saas-product': '/case-study/ai-appointment-setter',

  // Demo projects.
  'invoice-processing-gl-reconciliation': '/case-study/ai-invoice-processing-approval',
  'ai-voice-receptionist': '/case-study/ai-appointment-setter',
  'lead-routing-and-crm-enrichment': '/case-study/solar-lead-scoring-follow-up',
  'zero-touch-client-onboarding': '/case-study/hotel-employee-onboarding',
  'rag-knowledge-base': WORK,
  'multi-channel-order-sync': WORK
}

// Sent on every page and API reply.
export const SITE_SECURITY_HEADERS = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()'
  }
]

// Pictures and films in public/. Vercel's default makes the browser ask again on every visit; this keeps
// them for a day, then refreshes in the background. A replaced file can take a day to reach someone who
// has already been here, so give a new picture a new filename when it has to show at once.
const MEDIA_HEADERS = [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }]

export const BASE_PRIVATE_HEADERS = [
  { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' }
]

// API replies are data only: they never run scripts, load anything or sit in a frame.
const API_HEADERS = [
  { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
  { key: 'Content-Security-Policy', value: "default-src 'none'; frame-ancestors 'none'" },
  { key: 'X-Frame-Options', value: 'DENY' }
]

export const DASHBOARDS_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self' https://*.supabase.co wss://*.supabase.co; font-src 'self' https://fonts.gstatic.com; worker-src 'self' blob:; manifest-src 'self'; frame-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests"

// Client Desk (/dashboard) is a plain HTML page with one inline script. Its hash is worked out here on every
// build, so exactly that script runs and an injected one does not. blob: is how the script starts the unsealed
// app; https: pictures are for a wallpaper picked by address.
export function deskCsp(html: string) {
  const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    ([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`
  )

  return [
    "default-src 'self'",
    `script-src 'self' blob: ${hashes.join(' ')}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob:",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "object-src 'none'",
    'upgrade-insecure-requests'
  ].join('; ')
}

const DESK_CSP = deskCsp(readFileSync(join(process.cwd(), 'public/dashboard/index.html'), 'utf8'))

// The concept demos (Solvale Solar, Aldergate Advisory, Vela Dental, Solene Aesthetics, Marlowe Studio, Kaeva
// Atelier, Hearth & Desk, Saltmere, Fugari Realty, Cendrelle) are separate Next.js apps shown through this one.
// A new demo needs its name here as well as in src/lib/sample-demos.ts. They live on their own address:
// a page on ramonvallejera.com can read the sign-in the dashboards keep in the browser, a page on
// demos.ramonvallejera.com cannot.
const DEMOS = [
  'solar',
  'accounting',
  'dental',
  'medspa',
  'salon',
  'retail',
  'cafe',
  'hotel',
  'real-estate',
  'restaurant'
].map(name => `${name}-demo`)

const REDIRECTED_DEMOS = DEMOS.filter(demo => demo !== 'accounting-demo')

const DEMOS_HOST = 'demos.ramonvallejera.com'
const SITE_HOST = 'ramonvallejera.com'
const onHost = (host: string) => [{ type: 'host' as const, value: host.replaceAll('.', '\\.') }]

const nextConfig: NextConfig = {
  basePath: process.env.BASEPATH ?? '',
  reactStrictMode: true,
  pageExtensions: ['js', 'jsx', 'ts', 'tsx'],
  outputFileTracingIncludes: {
    '/api/mission-control/roles': ['./integrations/hermes/mission-control/roles/**/*']
  },

  // The private dashboard is a standalone page in public/dashboard/ (built in the
  // client-playbook repo), so its own CSS never meets the site's. /login sends you here.
  // Concept demos proxy only on demos.ramonvallejera.com via beforeFiles so
  // ramonvallejera.com/accounting-demo serves the Alder & Finch agent dashboard natively.
  rewrites: async () => ({
    beforeFiles: DEMOS.flatMap(demo => [
      { source: `/${demo}`, has: onHost(DEMOS_HOST), destination: `https://raijuu-${demo}.vercel.app/${demo}` },
      {
        source: `/${demo}/:path*`,
        has: onHost(DEMOS_HOST),
        destination: `https://raijuu-${demo}.vercel.app/${demo}/:path*`
      }
    ]),
    afterFiles: [{ source: '/dashboard', destination: '/dashboard/index.html' }]
  }),

  headers: async () => [
    { source: '/:path*', headers: SITE_SECURITY_HEADERS },
    { source: '/images/:path*', headers: MEDIA_HEADERS },
    { source: '/video/:path*', headers: MEDIA_HEADERS },
    { source: '/api/:path*', headers: API_HEADERS },
    ...DEMOS.flatMap(demo =>
      [`/${demo}`, `/${demo}/:path*`].map(source => ({
        source,
        has: onHost(DEMOS_HOST),
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }]
      }))
    ),
    {
      source: '/dashboard/:path*',
      headers: [...BASE_PRIVATE_HEADERS, { key: 'Content-Security-Policy', value: DESK_CSP }]
    },
    { source: '/dashboard', headers: [...BASE_PRIVATE_HEADERS, { key: 'Content-Security-Policy', value: DESK_CSP }] },
    {
      source: '/dashboards/:path*',
      headers: [...BASE_PRIVATE_HEADERS, { key: 'Content-Security-Policy', value: DASHBOARDS_CSP }]
    },
    {
      source: '/dashboards',
      headers: [...BASE_PRIVATE_HEADERS, { key: 'Content-Security-Policy', value: DASHBOARDS_CSP }]
    },
    { source: '/login', headers: [...BASE_PRIVATE_HEADERS, { key: 'Content-Security-Policy', value: DASHBOARDS_CSP }] }
  ],

  redirects: async () => [
    ...Object.entries(RETIRED_CASE_STUDIES).map(([from, to]) => ({
      source: `/case-study/${from}`,
      destination: to,
      permanent: true
    })),

    // Demo links already shared keep working, and the demos address shows nothing but demos.
    // Root /accounting-demo on ramonvallejera.com serves the Alder & Finch agent dashboard natively,
    // while /accounting-demo/* subpaths (basic, funnel) forward to Aldergate on demos.ramonvallejera.com.
    {
      source: `/:demo(${REDIRECTED_DEMOS.join('|')})/:path*`,
      has: onHost(SITE_HOST),
      destination: `https://${DEMOS_HOST}/:demo/:path*`,
      permanent: false
    },
    {
      source: '/accounting-demo/:path+',
      has: onHost(SITE_HOST),
      destination: `https://${DEMOS_HOST}/accounting-demo/:path+`,
      permanent: false
    },
    {
      source: `/:path((?!(?:${DEMOS.join('|')})(?:/|$)|_vercel/).*)`,
      has: onHost(DEMOS_HOST),
      destination: `https://${SITE_HOST}/`,
      permanent: false
    }
  ]
}

export default nextConfig
