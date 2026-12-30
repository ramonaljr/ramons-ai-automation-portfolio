import type { ReactNode } from 'react'

import type { Metadata } from 'next'
import { ArrowUpRight } from 'lucide-react'

// Component Imports
import { SiteNav } from '@/components/landing/site-nav'
import { SiteFooter } from '@/components/landing/site-footer'
import { ChatWidget } from '@/components/landing/chat-widget'
import { CONTAINER, DISPLAY_FONT, ICON_STROKE, PAGE } from '@/components/landing/motion'

// Data Imports
import {
  HIRE_CHECKS,
  HIRE_DESCRIPTION,
  HIRE_FAQS,
  HIRE_NOT_NEEDED,
  HIRE_PATH,
  HIRE_PROBLEMS,
  HIRE_TITLE
} from '@/lib/hire-page'
import { ENGAGEMENTS, financeYears, PROFILE } from '@/lib/portfolio'
import { breadcrumbLd, graph, pageMetadata, PERSON_ID } from '@/lib/seo'
import { abs, SITE_URL } from '@/lib/site'

const URL = abs(HIRE_PATH)

export const metadata: Metadata = pageMetadata({
  title: HIRE_TITLE,
  description: HIRE_DESCRIPTION,
  path: HIRE_PATH
})

const jsonLd = graph(
  {
    '@type': 'WebPage',
    '@id': `${URL}#webpage`,
    name: HIRE_TITLE,
    description: HIRE_DESCRIPTION,
    url: URL,
    isPartOf: { '@id': `${SITE_URL}#website` },
    about: { '@id': PERSON_ID, '@type': 'Person', name: PROFILE.name }
  },
  {
    '@type': 'FAQPage',
    '@id': `${URL}#faq`,
    url: URL,
    mainEntity: HIRE_FAQS.map(item => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer }
    }))
  },
  breadcrumbLd([
    { name: 'Home', url: abs('') },
    { name: 'Hire an AI automation specialist', url: URL }
  ])
)

const FACTS = [
  { label: 'Based in', value: `${PROFILE.location}, working remotely worldwide` },
  { label: 'Builds on', value: 'n8n, Zapier and Make' },
  { label: 'Pricing', value: 'Fixed per project, agreed in writing' },
  { label: 'Typical build', value: '1 to 4 weeks' },
  { label: 'Background', value: `${financeYears()}+ years in finance and accounting, ${PROFILE.credential}` },
  { label: 'First call', value: '30 minutes, free' }
]

const Heading = ({ children }: { children: ReactNode }) => (
  <h2
    className='text-ink text-2xl font-light tracking-tight text-balance lg:text-3xl'
    style={{ fontFamily: DISPLAY_FONT }}
  >
    {children}
  </h2>
)

const BookCall = () => (
  <a
    href='/contact'
    className='group bg-ink text-ground hover:bg-ink/90 inline-flex items-center gap-3 rounded-full py-2 pr-2 pl-6 text-[14px] tracking-wide transition-colors'
  >
    Book a free call
    <span className='flex h-8 w-8 items-center justify-center rounded-full bg-white/15 transition-colors group-hover:bg-white/25'>
      <ArrowUpRight size={14} strokeWidth={ICON_STROKE} aria-hidden='true' />
    </span>
  </a>
)

const TEXT_LINK =
  'text-ink decoration-rule-strong inline-block py-1 underline underline-offset-4 transition-colors hover:decoration-[var(--accent)]'

/**
 * For a buyer comparing freelancers. /services explains what is offered; this
 * page answers "should I hire this person", so it opens with the facts they
 * compare on and says plainly when they do not need anyone.
 */
const HirePage = () => {
  return (
    <div className={PAGE}>
      <SiteNav />

      <section className='px-6 pt-36 pb-16 md:px-12 lg:px-20 lg:pb-20'>
        <div className={`${CONTAINER} grid items-start gap-12 lg:grid-cols-[1.7fr_1fr] lg:gap-16`}>
          <div className='min-w-0'>
            <h1
              className='text-ink max-w-[18ch] text-[clamp(2.25rem,5vw,4rem)] leading-[1.05] font-light tracking-tight text-balance'
              style={{ fontFamily: DISPLAY_FONT }}
            >
              Hire an AI automation specialist
            </h1>
            <p className='text-ink-2 mt-7 max-w-2xl text-[17px] leading-relaxed'>
              I&rsquo;m {PROFILE.name}, a freelance {PROFILE.title} in the {PROFILE.location}. I take repeated work off
              your team by connecting the tools you already use with n8n, Zapier or Make, and adding AI where messages
              and documents need reading.
            </p>
            <p className='text-ink-2 mt-4 max-w-2xl text-[17px] leading-relaxed'>
              You get a fixed price before work starts, and the finished workflow runs in your own accounts.
            </p>
            <div className='mt-9 flex flex-wrap items-center gap-3'>
              <BookCall />
              <a
                href='/#portfolio'
                className='border-rule text-ink-2 hover:text-ink hover:border-rule-strong hover:bg-ink/3 inline-flex items-center rounded-full border px-5 py-3 text-[13px] tracking-wide transition-[color,background-color,border-color] duration-200'
              >
                See examples
              </a>
            </div>
          </div>

          <aside aria-label='At a glance' className='border-rule bg-surface rounded-2xl border p-6'>
            <div className='border-rule flex items-center gap-4 border-b pb-5'>
              <img
                src='/images/landing/ramon-avatar.webp'
                alt={PROFILE.name}
                width={56}
                height={56}
                className='h-14 w-14 rounded-full object-cover'
              />
              <div>
                <p className='text-ink text-[15px] font-medium'>{PROFILE.name}</p>
                <p className='text-ink-2 mt-0.5 text-[13px]'>{PROFILE.title}</p>
              </div>
            </div>
            <dl className='mt-5 space-y-4'>
              {FACTS.map(fact => (
                <div key={fact.label}>
                  <dt className='text-ink-2 text-[12px]'>{fact.label}</dt>
                  <dd className='text-ink mt-0.5 text-[14px] leading-snug'>{fact.value}</dd>
                </div>
              ))}
            </dl>
          </aside>
        </div>
      </section>

      <section className='border-rule border-t px-6 py-16 md:px-12 lg:px-20 lg:py-20'>
        <div className={CONTAINER}>
          <Heading>What I can take off your desk</Heading>
          <p className='text-ink-2 mt-4 max-w-2xl text-[15px] leading-relaxed'>
            Each example is a complete working build for a sample client, so you can see exactly how it runs.
          </p>
          <ul className='border-rule mt-8 border-t'>
            {HIRE_PROBLEMS.map(item => (
              <li
                key={item.problem}
                className='border-rule grid gap-x-12 gap-y-3 border-b py-7 md:grid-cols-[1fr_1.6fr]'
              >
                <h3 className='text-ink text-[18px] leading-snug font-medium text-balance'>{item.problem}</h3>
                <div>
                  <p className='text-ink-2 max-w-2xl text-[15px] leading-relaxed'>{item.fix}</p>
                  <p className='mt-2 flex flex-wrap gap-x-6 text-[14px]'>
                    <a href={item.build.href} className={TEXT_LINK}>
                      See the build: {item.build.label}
                    </a>
                    <a href={item.service.href} className={TEXT_LINK}>
                      {item.service.label}
                    </a>
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className='border-rule border-t px-6 py-16 md:px-12 lg:px-20 lg:py-20'>
        <div className={`${CONTAINER} grid gap-x-16 gap-y-8 lg:grid-cols-[1fr_1.6fr]`}>
          <div>
            <Heading>Five questions to ask any automation freelancer</Heading>
            <p className='text-ink-2 mt-4 max-w-md text-[15px] leading-relaxed'>
              I have {financeYears()}+ years in finance and accounting, where a small mistake costs real money. These
              are the questions I would ask before letting anyone automate my work, with my own answers.
            </p>
          </div>
          <dl className='space-y-7'>
            {HIRE_CHECKS.map(item => (
              <div key={item.ask}>
                <dt className='text-ink text-[16px] font-medium'>{item.ask}</dt>
                <dd className='text-ink-2 mt-1.5 max-w-2xl text-[15px] leading-relaxed'>{item.answer}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className='border-rule border-t px-6 py-16 md:px-12 lg:px-20 lg:py-20'>
        <div className={CONTAINER}>
          <Heading>Three ways to work together</Heading>
          <div className='mt-8 grid gap-4 md:grid-cols-3'>
            {ENGAGEMENTS.map(tier => (
              <div key={tier.name} className='border-rule bg-surface flex flex-col rounded-2xl border p-6'>
                <h3 className='text-ink text-[18px] font-medium'>{tier.name}</h3>
                <p className='text-ink-2 mt-2 text-[14px] leading-relaxed'>{tier.forWhen}</p>
                <p className='text-ink-2 mt-3 mb-6 text-[14px] leading-relaxed'>
                  <strong className='text-ink font-medium'>You get:</strong> {tier.outcome}
                </p>
                <p className='border-rule text-ink-2 mt-auto border-t pt-4 text-[14px] leading-relaxed'>
                  <span className='text-ink font-medium'>{tier.pricing}</span>, {tier.pricingNote}
                  <br />
                  {tier.duration}
                </p>
              </div>
            ))}
          </div>
          <p className='mt-6 text-[14px]'>
            <a href='/services#engagement' className={TEXT_LINK}>
              See what each one includes
            </a>
          </p>
        </div>
      </section>

      <section className='border-rule border-t px-6 py-16 md:px-12 lg:px-20 lg:py-20'>
        <div className={CONTAINER}>
          <Heading>When you don&rsquo;t need to hire anyone</Heading>
          <div className='mt-8 grid gap-x-12 gap-y-8 md:grid-cols-3'>
            {HIRE_NOT_NEEDED.map(item => (
              <div key={item.title}>
                <h3 className='text-ink text-[16px] font-medium'>{item.title}</h3>
                <p className='text-ink-2 mt-2 text-[15px] leading-relaxed'>{item.body}</p>
              </div>
            ))}
          </div>
          <p className='text-ink-2 mt-8 max-w-2xl text-[15px] leading-relaxed'>
            Not sure? Bring it to the free call. If it isn&rsquo;t worth automating, I&rsquo;ll tell you.
          </p>
        </div>
      </section>

      <section id='faq' className='border-rule scroll-mt-28 border-t px-6 py-16 md:px-12 lg:px-20 lg:py-20'>
        <div className={`${CONTAINER} grid gap-x-16 gap-y-8 lg:grid-cols-[1fr_1.6fr]`}>
          <Heading>Questions before you hire</Heading>
          <div className='space-y-8'>
            {HIRE_FAQS.map(item => (
              <div key={item.question}>
                <h3 className='text-ink text-[16px] font-medium'>{item.question}</h3>
                <p className='text-ink-2 mt-2 max-w-2xl text-[15px] leading-relaxed'>{item.answer}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className='px-6 pb-24 md:px-12 lg:px-20'>
        <div className={CONTAINER}>
          <div className='border-rule bg-surface-raised rounded-2xl border p-8 sm:p-10'>
            <Heading>Tell me what you want off your desk</Heading>
            <p className='text-ink-2 mt-3 max-w-xl text-[15px] leading-relaxed'>
              In 30 minutes you walk me through the work as it runs today. I tell you whether it is worth automating, on
              which platform, and roughly what it would take.
            </p>
            <div className='mt-7 flex flex-wrap items-center gap-3'>
              <BookCall />
              <a
                href={PROFILE.calendly}
                target='_blank'
                rel='noopener noreferrer'
                className='border-rule text-ink-2 hover:text-ink hover:border-rule-strong hover:bg-ink/3 inline-flex items-center rounded-full border px-5 py-3 text-[13px] tracking-wide transition-[color,background-color,border-color] duration-200'
              >
                Book on Calendly
              </a>
            </div>
          </div>
        </div>
      </section>

      <SiteFooter />
      <ChatWidget />

      <script
        type='application/ld+json'
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
    </div>
  )
}

export default HirePage
