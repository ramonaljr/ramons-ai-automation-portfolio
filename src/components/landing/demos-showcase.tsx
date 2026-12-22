'use client'

import { useState } from 'react'

import { AnimatePresence, motion } from 'motion/react'
import { ArrowUpRight } from 'lucide-react'

import {
  ArrowIcon,
  CONTAINER,
  DISPLAY_FONT,
  EASE_CSS,
  ICON_STROKE,
  pillSpring,
  usePrefersReducedMotion
} from '@/components/landing/motion'
import {
  DEMO_CATEGORIES,
  DEMO_TIERS,
  demoHref,
  PACKAGE_LAYERS,
  SAMPLE_DEMOS,
  type DemoCategoryFilter,
  type DemoTier,
  type DemoTierId,
  type SampleDemo
} from '@/lib/sample-demos'

const CATEGORY_COUNTS: Record<DemoCategoryFilter, number> = {
  all: SAMPLE_DEMOS.length,
  'home-local': SAMPLE_DEMOS.filter(demo => demo.category === 'home-local').length,
  'health-beauty': SAMPLE_DEMOS.filter(demo => demo.category === 'health-beauty').length,
  'b2b-retail': SAMPLE_DEMOS.filter(demo => demo.category === 'b2b-retail').length
}

const CARD_LINKS: { id: Exclude<DemoTierId, 'crm'>; label: string; suffix: string }[] = [
  { id: 'premium', label: 'Premium', suffix: '' },
  { id: 'basic', label: 'Basic', suffix: '/basic' },
  { id: 'funnel', label: 'Funnel + CRM', suffix: '/funnel' }
]

const EASE = [0.16, 1, 0.3, 1] as const

export function DemosShowcase() {
  const [activeTier, setActiveTier] = useState<DemoTierId>('premium')
  const [activeCategory, setActiveCategory] = useState<DemoCategoryFilter>('all')
  const reduced = usePrefersReducedMotion()

  const tier = DEMO_TIERS.find(item => item.id === activeTier) ?? DEMO_TIERS[0]

  const filteredDemos =
    activeCategory === 'all' ? SAMPLE_DEMOS : SAMPLE_DEMOS.filter(demo => demo.category === activeCategory)

  const transition = reduced ? { duration: 0 } : pillSpring

  return (
    <>
      <section id='showcase' className='saas-section scroll-mt-24 px-6 pt-10 pb-20 md:px-12 md:pt-12 md:pb-24 lg:px-20'>
        <div className={CONTAINER}>
          {/* Controls bar: tier switcher + category filter */}
          <div className='border-rule flex flex-col gap-5 border-y py-5 lg:flex-row lg:items-center lg:justify-between lg:gap-6'>
            <div className='flex flex-col gap-2.5'>
              <span className='text-ink-3 font-mono text-[11px] tracking-[0.2em] uppercase'>Preview tier</span>
              <div
                role='tablist'
                aria-label='Sample website tier'
                className='bg-surface border-rule grid w-full grid-cols-2 items-center gap-1 rounded-2xl border p-1 sm:inline-flex sm:w-fit sm:max-w-full sm:rounded-full'
              >
                {DEMO_TIERS.map(item => {
                  const selected = item.id === activeTier

                  return (
                    <button
                      key={item.id}
                      type='button'
                      role='tab'
                      aria-selected={selected}
                      onClick={() => setActiveTier(item.id)}
                      className={`relative cursor-pointer rounded-xl px-3.5 py-2 text-center text-[13px] whitespace-nowrap transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] sm:rounded-full ${
                        selected ? 'text-ground font-medium' : 'text-ink-2 hover:text-ink'
                      }`}
                    >
                      {selected && (
                        <motion.span
                          layoutId='demo-tier-pill'
                          transition={transition}
                          className='bg-ink absolute inset-0 rounded-xl sm:rounded-full'
                          aria-hidden='true'
                        />
                      )}
                      <span className='relative z-10 sm:hidden'>{item.shortLabel}</span>
                      <span className='relative z-10 hidden sm:inline'>{item.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className='flex flex-col gap-2.5 lg:items-end'>
              <span className='text-ink-3 font-mono text-[11px] tracking-[0.2em] uppercase'>Industry</span>
              <div
                role='group'
                aria-label='Filter sample websites by industry'
                className='flex flex-wrap items-center gap-1.5'
              >
                {DEMO_CATEGORIES.map(category => {
                  const selected = category.id === activeCategory

                  return (
                    <button
                      key={category.id}
                      type='button'
                      aria-pressed={selected}
                      onClick={() => setActiveCategory(category.id)}
                      className={`relative cursor-pointer rounded-full border px-3.5 py-1.5 text-[13px] whitespace-nowrap transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                        selected
                          ? 'text-ink border-transparent font-medium'
                          : 'border-rule-strong text-ink-2 hover:text-ink hover:bg-ink/3'
                      }`}
                    >
                      {selected && (
                        <motion.span
                          layoutId='demo-category-pill'
                          transition={transition}
                          className='bg-surface-raised absolute inset-0 rounded-full border border-[var(--accent)]'
                          aria-hidden='true'
                        />
                      )}
                      <span className='relative z-10'>
                        {category.label}{' '}
                        <span className={selected ? 'text-[var(--accent)] tabular-nums' : 'text-ink-3 tabular-nums'}>
                          ({CATEGORY_COUNTS[category.id]})
                        </span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          {/* Active tier context line */}
          <div className='mt-5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2'>
            <p className='text-ink-2 text-[14px] leading-relaxed'>
              <span className='text-ink font-medium'>{tier.label}:</span> {tier.description}
            </p>
            <p className='text-ink-3 font-mono text-[11px] tracking-[0.14em]'>
              Showing {filteredDemos.length} of {SAMPLE_DEMOS.length} live builds
            </p>
          </div>

          {/* 1 + 3 + 3 grid on All; uniform cards when filtered */}
          <motion.div layout={!reduced} className='mt-9 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3 lg:gap-7'>
            <AnimatePresence mode='popLayout' initial={false}>
              {filteredDemos.map((demo, index) => {
                const isLead = activeCategory === 'all' && index === 0

                return <DemoCard key={demo.id} demo={demo} tier={tier} isLead={isLead} reduced={reduced} />
              })}
            </AnimatePresence>
          </motion.div>

          <p className='text-ink-3 mt-8 text-[13px] leading-relaxed'>
            Each concept build runs on its own isolated origin (
            <span className='text-ink-2 font-mono text-[12px]'>demos.ramonvallejera.com</span>) so you can click through
            the website, funnel, and CRM preview in a new tab.
          </p>
        </div>
      </section>

      {/* Modular 4-package breakdown */}
      <section
        id='packages'
        className='saas-section border-rule scroll-mt-24 border-t px-6 pt-16 pb-20 md:px-12 md:pt-24 md:pb-24 lg:px-20'
      >
        <div className={CONTAINER}>
          <div className='max-w-2xl'>
            <span className='text-ink-3 inline-flex items-center gap-3 font-mono text-[12px] tracking-[0.25em]'>
              HOW IT&rsquo;S PACKAGED
            </span>
            <h2
              className='text-ink mt-5 text-[clamp(2rem,4vw,3.25rem)] leading-[1.06] font-light tracking-tight'
              style={{ fontFamily: DISPLAY_FONT }}
            >
              Start with the site, layer the system.
            </h2>
            <p className='text-ink-2 mt-5 text-[15px] leading-relaxed'>
              Every demo shows the same modular stack. Launch with the website tier you need now, then bolt on the
              funnel, CRM pipeline, and backend automations when you are ready.
            </p>
          </div>

          <ol className='mt-12 grid grid-cols-1 gap-x-8 gap-y-10 md:grid-cols-2 lg:grid-cols-4'>
            {PACKAGE_LAYERS.map(layer => (
              <li
                key={layer.number}
                className={`flex flex-col border-t pt-6 ${
                  layer.featured ? 'border-[var(--accent)]' : 'border-rule-strong'
                }`}
              >
                <div className='flex items-center justify-between gap-3'>
                  <span className='text-ink-3 font-mono text-[11px] tracking-[0.18em] uppercase'>{layer.tag}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      layer.featured ? 'text-[var(--accent)]' : 'text-ink-4'
                    }`}
                  >
                    {layer.number}
                  </span>
                </div>

                <h3
                  className='text-ink mt-4 text-[1.45rem] leading-[1.2] font-light tracking-tight'
                  style={{ fontFamily: DISPLAY_FONT }}
                >
                  {layer.title}
                </h3>

                <p className='text-ink-2 mt-3 flex-1 text-[14px] leading-relaxed'>{layer.description}</p>

                <ul className='border-rule mt-6 flex flex-col gap-2 border-t pt-4 text-[13px] leading-snug'>
                  {layer.includes.map(item => (
                    <li key={item} className='text-ink-3 flex items-start gap-2.5'>
                      <span
                        className={`mt-[7px] h-1 w-1 shrink-0 rounded-full ${
                          layer.featured ? 'bg-[var(--accent)]' : 'bg-ink-4'
                        }`}
                        aria-hidden='true'
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Calm editorial CTA */}
      <section className='saas-section border-rule border-t px-6 py-20 md:px-12 md:py-24 lg:px-20'>
        <div className={CONTAINER}>
          <div className='bg-surface-raised border-rule flex flex-col items-start justify-between gap-8 rounded-3xl border px-7 py-10 md:flex-row md:items-center md:px-12 md:py-14'>
            <div className='max-w-xl'>
              <span className='text-ink-3 font-mono text-[12px] tracking-[0.22em] uppercase'>Custom build</span>
              <h2
                className='text-ink mt-4 text-[clamp(1.85rem,3.6vw,2.85rem)] leading-[1.08] font-light tracking-tight'
                style={{ fontFamily: DISPLAY_FONT }}
              >
                Want this tailored to your business?
              </h2>
              <p className='text-ink-2 mt-4 text-[15px] leading-relaxed'>
                Pick the closest sample, tell me what you want the site and follow-up system to handle, and I will send
                back a clear scope and fixed price before work starts.
              </p>
            </div>

            <div className='flex flex-wrap items-center gap-3'>
              <a
                href='/contact'
                className='group bg-ink text-ground hover:bg-ink/90 inline-flex items-center gap-3 rounded-full py-2 pr-2 pl-6 text-[14px] tracking-wide transition-colors'
              >
                Book a free call
                <span className='flex h-8 w-8 items-center justify-center rounded-full bg-white/15 transition-colors group-hover:bg-white/25'>
                  <ArrowIcon />
                </span>
              </a>
              <a
                href='/services'
                className='border-rule-strong text-ink-2 hover:text-ink hover:bg-ink/3 inline-flex items-center rounded-full border px-5 py-3 text-[13px] tracking-wide transition-colors'
              >
                View services
              </a>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}

function DemoCard({
  demo,
  tier,
  isLead,
  reduced
}: {
  demo: SampleDemo
  tier: DemoTier
  isLead: boolean
  reduced: boolean
}) {
  const primaryHref = demoHref(demo.slug, tier.suffix)
  const primaryLabel = tier.id === 'crm' ? 'Open CRM view' : `Open ${tier.shortLabel}`

  return (
    <motion.article
      layout={!reduced}
      initial={reduced ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduced ? undefined : { opacity: 0, y: 8 }}
      transition={reduced ? { duration: 0 } : { duration: 0.4, ease: EASE }}
      className={`bg-surface-raised border-rule hover:border-rule-strong group flex flex-col overflow-hidden rounded-2xl border transition-[border-color,box-shadow] duration-300 hover:shadow-[0_18px_40px_-24px_rgba(20,24,33,0.22)] ${
        isLead ? 'md:col-span-2 lg:col-span-3 lg:grid lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]' : ''
      }`}
    >
      <a
        href={primaryHref}
        target='_blank'
        rel='noopener noreferrer'
        aria-label={`${demo.brand} — open ${tier.label} in a new tab`}
        className={`bg-surface relative block overflow-hidden ${
          isLead ? 'border-rule border-b lg:border-r lg:border-b-0' : 'border-rule border-b'
        }`}
      >
        <div className='aspect-[16/10] w-full overflow-hidden'>
          <img
            src={demo.preview}
            alt={demo.previewAlt}
            width={1280}
            height={800}
            loading={isLead ? 'eager' : 'lazy'}
            decoding='async'
            className='h-full w-full object-cover object-top transition-transform duration-500 ease-out group-hover:scale-[1.02] motion-reduce:transform-none'
            style={{ transitionTimingFunction: EASE_CSS.entrance }}
          />
        </div>
      </a>

      <div className={`flex flex-1 flex-col justify-between ${isLead ? 'p-6 sm:p-8 lg:p-10' : 'p-6'}`}>
        <div>
          <div className='flex items-center justify-between gap-3'>
            <p className='text-ink-3 inline-flex items-center gap-2.5 font-mono text-[11px] tracking-[0.18em] uppercase'>
              <span className='text-[var(--accent)] tabular-nums'>{demo.number}</span>
              <span aria-hidden='true' className='text-ink-4'>
                ·
              </span>
              <span>{demo.industry}</span>
            </p>
            {isLead && (
              <span className='border-rule text-ink-3 hidden rounded-full border px-2.5 py-0.5 font-mono text-[10px] tracking-[0.16em] uppercase sm:inline-flex'>
                Featured build
              </span>
            )}
          </div>

          <h3
            className={`text-ink mt-4 leading-[1.12] font-light tracking-tight ${
              isLead ? 'text-[clamp(1.75rem,3vw,2.5rem)]' : 'text-[1.55rem]'
            }`}
            style={{ fontFamily: DISPLAY_FONT }}
          >
            <a
              href={primaryHref}
              target='_blank'
              rel='noopener noreferrer'
              className='transition-colors duration-200 hover:text-[var(--accent)]'
            >
              {demo.brand}
            </a>
          </h3>

          <p className={`text-ink-2 mt-3 leading-relaxed ${isLead ? 'max-w-lg text-[15px]' : 'text-[14px]'}`}>
            {demo.summary}
          </p>

          <ul className='mt-5 flex flex-wrap gap-2' aria-label={`${demo.brand} highlights`}>
            {demo.highlights.map(tag => (
              <li
                key={tag}
                className='border-rule bg-surface text-ink-3 rounded-full border px-2.5 py-1 text-[12px] leading-none'
              >
                {tag}
              </li>
            ))}
          </ul>
        </div>

        <div className='border-rule mt-7 flex flex-col gap-3.5 border-t pt-4'>
          {tier.id === 'crm' && (
            <a
              href={primaryHref}
              target='_blank'
              rel='noopener noreferrer'
              className='bg-ink text-ground hover:bg-ink/90 inline-flex w-fit items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-medium transition-colors'
            >
              {primaryLabel}
              <ArrowUpRight size={14} strokeWidth={ICON_STROKE} aria-hidden='true' />
            </a>
          )}

          <div className='flex flex-wrap items-center gap-x-4 gap-y-2'>
            {CARD_LINKS.map(link => {
              const isSelected = tier.id === link.id

              return (
                <a
                  key={link.id}
                  href={demoHref(demo.slug, link.suffix)}
                  target='_blank'
                  rel='noopener noreferrer'
                  className={`inline-flex items-center gap-1 text-[13px] whitespace-nowrap transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                    isSelected ? 'font-medium text-[var(--accent)] hover:opacity-80' : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  <span>{link.label}</span>
                  <ArrowUpRight
                    size={13}
                    strokeWidth={ICON_STROKE}
                    className='shrink-0 transition-transform duration-200 group-hover:translate-x-[1px] group-hover:-translate-y-[1px]'
                    aria-hidden='true'
                  />
                </a>
              )
            })}
          </div>
        </div>
      </div>
    </motion.article>
  )
}
