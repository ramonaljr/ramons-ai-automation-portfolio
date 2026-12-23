import type { Metadata } from 'next'

// Component Imports
import { SiteNav } from '@/components/landing/site-nav'
import { SiteFooter } from '@/components/landing/site-footer'
import { ChatWidget } from '@/components/landing/chat-widget'
import { ParticleField } from '@/components/landing/particle-field'
import { PageScene } from '@/components/landing/page-scene'
import { ServicesSection } from '@/components/landing/services-section'
import { HowItWorksSection } from '@/components/landing/how-it-works-section'
import { EngagementSection } from '@/components/landing/engagement-section'
import { FaqSection } from '@/components/landing/faq-section'
import { CONTAINER, DISPLAY_FONT, PAGE } from '@/components/landing/motion'

// Data Imports
import { FAQS } from '@/lib/portfolio'
import { breadcrumbLd, graph, pageMetadata, PERSON_ID } from '@/lib/seo'
import { abs, SITE_URL } from '@/lib/site'

const URL = abs('/services')

const DESCRIPTION =
  'What I build, how a project is priced and run, and answers about access, ownership and reliability: audit, fixed-price build or retainer, all agreed up front.'

export const metadata: Metadata = pageMetadata({
  title: 'Services, pricing and FAQ',
  description: DESCRIPTION,
  path: '/services'
})

/**
 * The FAQPage node moved here with the questions. Its markup has to describe
 * questions visible on the page that carries it, so it left the homepage's
 * graph when the FAQ did; it is built from the same `FAQS` the section
 * renders, so the two cannot drift.
 */
const jsonLd = graph(
  {
    '@type': 'WebPage',
    '@id': `${URL}#webpage`,
    name: 'Services, pricing and FAQ',
    description: DESCRIPTION,
    url: URL,
    isPartOf: { '@id': `${SITE_URL}#website` },
    about: { '@id': PERSON_ID }
  },
  {
    '@type': 'FAQPage',
    '@id': `${URL}#faq`,
    mainEntity: FAQS.map(item => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer }
    }))
  },
  breadcrumbLd([
    { name: 'Home', url: abs('') },
    { name: 'Services', url: URL }
  ])
)

/**
 * Everything a buyer checks before booking a call, on one page: the offer,
 * how a project runs step by step, how it is priced, and the questions. The
 * homepage shows the offer in short, the same pricing path and four of the
 * questions; this page keeps everything, with the FAQPage markup.
 */
const ServicesPage = () => {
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
                SERVICES
              </span>

              <h1
                data-leaf-clear
                className='text-ink mt-7 max-w-[16ch] text-[clamp(2.25rem,5.5vw,4.5rem)] leading-[1.02] font-light tracking-tight'
                style={{ fontFamily: DISPLAY_FONT }}
              >
                Services, pricing and questions.
              </h1>

              <p className='text-ink-3 mt-7 max-w-2xl text-[16px] leading-relaxed'>
                What I build, how a project is priced and run, and straight answers about access, ownership and what
                happens when something fails. Every price is agreed in writing before work starts.
              </p>

              <nav aria-label='On this page' className='services-page-jump'>
                <a href='#services'>What I build</a>
                <a href='#process'>How it works</a>
                <a href='#engagement'>Working together</a>
                <a href='#faq'>Questions</a>
              </nav>
            </div>
          </header>

          <ServicesSection />

          <section className='saas-section border-rule border-t px-6 py-12 md:px-12 md:py-14 lg:px-20'>
            <div className={CONTAINER}>
              <div className='bg-surface-raised border-rule flex flex-col items-start justify-between gap-5 rounded-2xl border px-6 py-6 sm:px-8 md:flex-row md:items-center'>
                <div className='max-w-xl'>
                  <p className='text-ink-3 font-mono text-[11px] tracking-[0.2em] uppercase'>Live concept builds</p>
                  <p className='text-ink-2 mt-2 text-[15px] leading-relaxed'>
                    Want to see how the websites and lead funnels look before we scope a project? Browse Basic, Premium,
                    and Funnel + CRM tiers side by side.
                  </p>
                </div>
                <a
                  href='/demos'
                  className='border-rule-strong text-ink hover:bg-ink/3 inline-flex shrink-0 items-center gap-2 rounded-full border px-5 py-2.5 text-[13px] font-medium whitespace-nowrap transition-colors hover:border-[var(--accent)]'
                >
                  Sample websites across 10 industries
                  <span aria-hidden='true' className='text-[var(--accent)]'>
                    →
                  </span>
                </a>
              </div>
            </div>
          </section>

          <HowItWorksSection />
          <EngagementSection />
          <FaqSection />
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

export default ServicesPage
