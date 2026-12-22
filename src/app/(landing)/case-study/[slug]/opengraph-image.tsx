import { ImageResponse } from 'next/og'

import { getCaseStudies, getCaseStudyBySlug } from '@/lib/case-studies'
import { PROFILE } from '@/lib/portfolio'

/**
 * The social card for a case study, rendered at build time.
 *
 * Emits a real 1200x630 PNG with zero remote fetches so builds never hang or
 * fail on external assets, matching the site's cream ground and terracotta
 * accent.
 */

export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'
export const alt = `Case study by ${PROFILE.name}`

export async function generateStaticParams() {
  const caseStudies = await getCaseStudies()

  return caseStudies.map(cs => ({ slug: cs.slug }))
}

export default async function OpengraphImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const caseStudy = await getCaseStudyBySlug(slug)

  const title = caseStudy?.metadata.title ?? 'Case Study'

  const eyebrow =
    [caseStudy?.metadata.platform, caseStudy?.metadata.categories?.[0]]
      .filter(Boolean)
      .map(part => part!.toUpperCase())
      .join(' · ') || 'CASE STUDY'

  const keyOutcome = caseStudy?.metadata.keyOutcome

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        backgroundColor: '#F5F4F0',
        padding: '72px 80px',
        fontFamily: 'sans-serif'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
        <div style={{ width: 56, height: 2, backgroundColor: '#B4652F' }} />
        <div style={{ fontSize: 22, letterSpacing: 6, color: '#6B635B' }}>{eyebrow}</div>
      </div>

      <div
        style={{
          display: 'flex',
          fontSize: title.length > 56 ? 58 : 72,
          lineHeight: 1.08,
          color: '#2A2724',
          letterSpacing: -2,
          maxWidth: 1000
        }}
      >
        {title}
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          borderTop: '1px solid #D9D5CD',
          paddingTop: 28
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 28, color: '#2A2724' }}>{PROFILE.name}</div>
          <div style={{ fontSize: 21, color: '#6B635B' }}>{PROFILE.title}</div>
        </div>
        {keyOutcome ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
            <div style={{ fontSize: 32, color: '#B4652F', fontWeight: 600 }}>{keyOutcome.value}</div>
            <div style={{ fontSize: 18, color: '#6B635B' }}>{keyOutcome.label}</div>
          </div>
        ) : null}
      </div>
    </div>,
    size
  )
}
