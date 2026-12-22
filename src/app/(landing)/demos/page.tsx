import type { Metadata } from 'next'

// Component Imports
import { SiteNav } from '@/components/landing/site-nav'
import { SiteFooter } from '@/components/landing/site-footer'
import { ChatWidget } from '@/components/landing/chat-widget'
import { ParticleField } from '@/components/landing/particle-field'
import { PageScene } from '@/components/landing/page-scene'
import { DemosShowcase } from '@/components/landing/demos-showcase'
import { CONTAINER, DISPLAY_FONT, PAGE } from '@/components/landing/motion'

// Data Imports
import { breadcrumbLd, graph, pageMetadata, PERSON_ID } from '@/lib/seo'
import { abs, SITE_URL } from '@/lib/site'

const URL = abs('/demos')

const DESCRIPTION =
  'Seven live concept websites across solar, accounting, dental, medspa, salon, retail, and café industries—built in Basic, Premium, and Funnel + GHL CRM tiers.'

export const metadata: Metadata = pageMetadata({
  title: 'Sample websites across 7 industries',
  description: DESCRIPTION,
  path: '/demos'
})

const jsonLd = graph(
  {
    '@type': 'WebPage',
    '@id': `${URL}#webpage`,
    name: 'Sample websites across 7 industries',
    description: DESCRIPTION,
    url: URL,
    isPartOf: { '@id': `${SITE_URL}#website` },
    about: { '@id': PERSON_ID }
  },
  breadcrumbLd([
    { name: 'Home', url: abs('') },
    { name: 'Sample websites', url: URL }
  ])
)

const DemosPage = () => {
  return (
    <div className={PAGE}>
      <SiteNav />

      <div className='relative'>
        <ParticleField />

        <div className='relative z-10'>
          <header className='relative isolate px-6 pt-36 pb-4 md:px-12 lg:px-20 lg:pt-44'>
            <PageScene />
            <div className={CONTAINER}>
              <span className='text-ink-3 inline-flex items-center gap-3 font-mono text-[12px] tracking-[0.25em]'>
                SAMPLE WEBSITES
              </span>

              <h1
                data-leaf-clear
                className='text-ink mt-7 max-w-[16ch] text-[clamp(2.25rem,5.5vw,4.5rem)] leading-[1.02] font-light tracking-tight'
                style={{ fontFamily: DISPLAY_FONT }}
              >
                Seven industries, built across three tiers.
              </h1>

              <p className='text-ink-3 mt-7 max-w-2xl text-[16px] leading-relaxed'>
                Explore live concept builds across home services, healthcare, advisory, retail, and hospitality. Every
                project ships in a Basic site, a Premium editorial build, and a Funnel + GHL CRM preview so you can
                compare what fits before we build yours.
              </p>

              <nav aria-label='On this page' className='services-page-jump'>
                <a href='#showcase'>Browse all 7</a>
                <a href='#packages'>How it&rsquo;s packaged</a>
              </nav>
            </div>
          </header>

          <DemosShowcase />
          <SiteFooter />
        </div>
      </div>

      <ChatWidget />

      <script
        type='application/ld+json'
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
    </div>
  )
}

export default DemosPage
