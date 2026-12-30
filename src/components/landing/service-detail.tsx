import { ArrowLeft, ArrowUpRight, Check } from 'lucide-react'

import { SiteNav } from '@/components/landing/site-nav'
import { SiteFooter } from '@/components/landing/site-footer'
import { ChatWidget } from '@/components/landing/chat-widget'
import { PixelIcon } from '@/components/landing/pixel-icon'

import type { CaseStudyMetadata } from '@/lib/case-studies'
import type { PostMetadata } from '@/lib/posts'
import type { Service } from '@/lib/portfolio'
import { PROFILE } from '@/lib/portfolio'
import { SERVICE_DEMOS } from '@/lib/sample-demos'

import { CONTAINER, DISPLAY_FONT, ICON_STROKE, PAGE } from '@/components/landing/motion'

export function ServiceDetail({
  service,
  others,
  caseStudies,
  posts
}: {
  service: Service
  others: Service[]
  caseStudies: CaseStudyMetadata[]
  posts: PostMetadata[]
}) {
  const demos = SERVICE_DEMOS[service.slug] ?? []

  return (
    <div className={PAGE}>
      <SiteNav />

      {/* ── Header ───────────────────────────────────────────────────────── */}
      <section className='px-6 pt-36 pb-14 md:px-12 lg:px-20'>
        <div className={CONTAINER}>
          <a
            href='/services'
            className='text-ink-2 hover:text-ink mb-10 inline-flex items-center gap-2 text-[13px] transition-colors'
          >
            <ArrowLeft size={14} strokeWidth={ICON_STROKE} aria-hidden='true' /> All services
          </a>

          <div className='flex items-start gap-5'>
            <span className='bg-surface-raised border-rule hidden h-[72px] w-[72px] shrink-0 items-center justify-center rounded-full border sm:flex'>
              <PixelIcon type='platform' size={30} />
            </span>
            <div>
              <span className='text-ink-2 bg-ink/4 inline-flex items-center rounded-full px-3 py-1 font-mono text-[12px] tracking-widest'>
                {service.duration.toUpperCase()}
              </span>
              <h1
                className='text-ink mt-4 text-[clamp(2rem,4.5vw,3.5rem)] leading-[1.05] font-light tracking-tight'
                style={{ fontFamily: DISPLAY_FONT }}
              >
                {service.title}
              </h1>
            </div>
          </div>
        </div>
      </section>

      {/* ── Body + sidebar ───────────────────────────────────────────────── */}
      <section className='px-6 pb-32 md:px-12 lg:px-20'>
        <div className={`${CONTAINER} grid items-start gap-10 lg:grid-cols-[1.7fr_1fr] lg:gap-16`}>
          {/* Main column */}
          <div className='min-w-0'>
            <p className='text-ink-2 max-w-2xl text-[16px] leading-relaxed'>{service.description}</p>
            <p className='text-ink-2 mt-5 max-w-2xl text-[15px] leading-relaxed'>{service.detail}</p>

            {/* Workflow mockup */}
            <div className='border-rule bg-surface-raised mt-12 overflow-hidden rounded-2xl border'>
              <img
                src={`/images/services/${service.slug}.svg`}
                alt={`Workflow diagram for ${service.title}`}
                width={1200}
                height={600}
                className='h-auto w-full'
              />
            </div>

            {/* What's included */}
            <h2
              className='text-ink mt-16 text-2xl font-light tracking-tight lg:text-3xl'
              style={{ fontFamily: DISPLAY_FONT }}
            >
              What is included
            </h2>
            <ul className='mt-6 grid gap-x-8 gap-y-3.5 sm:grid-cols-2'>
              {service.includes.map(it => (
                <li key={it} className='text-ink-2 flex items-start gap-2.5 text-[14px] leading-snug'>
                  <span className='text-ink-2'>
                    <Check size={14} strokeWidth={ICON_STROKE} aria-hidden='true' className='mt-[3px] shrink-0' />
                  </span>
                  {it}
                </li>
              ))}
            </ul>

            {/* Deliverables */}
            <h2
              className='text-ink mt-16 text-2xl font-light tracking-tight lg:text-3xl'
              style={{ fontFamily: DISPLAY_FONT }}
            >
              What you receive
            </h2>
            <div className='mt-6 grid gap-4 sm:grid-cols-2'>
              {service.deliverables.map(d => (
                <div
                  key={d.title}
                  className='border-rule bg-surface hover:bg-surface-raised hover:border-rule rounded-xl border p-5 transition-[color,background-color,border-color] duration-200'
                >
                  <div className='flex items-start gap-2.5'>
                    <span className='text-ink-2'>
                      <Check size={14} strokeWidth={ICON_STROKE} aria-hidden='true' className='mt-[3px] shrink-0' />
                    </span>
                    <div>
                      <h3 className='text-ink text-[15px] font-medium'>{d.title}</h3>
                      <p className='text-ink-2 mt-1.5 text-[14px] leading-relaxed'>{d.desc}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Qualities */}
            <h2
              className='text-ink mt-16 text-2xl font-light tracking-tight lg:text-3xl'
              style={{ fontFamily: DISPLAY_FONT }}
            >
              How it is built
            </h2>
            <ul className='mt-6 grid gap-x-8 gap-y-3.5 sm:grid-cols-2'>
              {service.qualities.map(q => (
                <li key={q} className='text-ink-2 flex items-start gap-2.5 text-[14px] leading-snug'>
                  <span className='text-ink-2'>
                    <Check size={14} strokeWidth={ICON_STROKE} aria-hidden='true' className='mt-[3px] shrink-0' />
                  </span>
                  {q}
                </li>
              ))}
            </ul>

            {/* Live demos */}
            {demos.length > 0 && (
              <>
                <div className='mt-16 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2'>
                  <h2
                    className='text-ink text-2xl font-light tracking-tight lg:text-3xl'
                    style={{ fontFamily: DISPLAY_FONT }}
                  >
                    Try a live demo
                  </h2>
                  <a
                    href='/demos'
                    className='text-ink-2 hover:text-ink inline-flex items-center gap-2 text-[13px] transition-colors'
                  >
                    All sample websites
                    <ArrowUpRight size={14} strokeWidth={ICON_STROKE} aria-hidden='true' />
                  </a>
                </div>
                <div className='mt-6 grid gap-4 sm:grid-cols-2'>
                  {demos.map(demo => (
                    <a
                      key={demo.href}
                      href={demo.href}
                      target='_blank'
                      rel='noopener noreferrer'
                      className='group border-rule bg-surface hover:bg-surface-raised hover:border-rule-strong rounded-xl border p-5 transition-[color,background-color,border-color] duration-200'
                    >
                      <div className='flex items-center justify-between gap-3'>
                        <span className='text-ink-3 font-mono text-[12px] tracking-widest uppercase'>{demo.kind}</span>
                        <ArrowUpRight
                          size={14}
                          strokeWidth={ICON_STROKE}
                          aria-hidden='true'
                          className='text-ink-3 group-hover:text-ink transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5'
                        />
                      </div>
                      <h3 className='text-ink mt-2.5 text-[15px] leading-snug font-medium'>
                        {demo.title}
                        <span className='sr-only'> (opens in a new tab)</span>
                      </h3>
                      <p className='text-ink-2 mt-2 text-[13px] leading-relaxed'>{demo.description}</p>
                    </a>
                  ))}
                </div>
              </>
            )}

            {/* Related builds */}
            {caseStudies.length > 0 && (
              <>
                <h2
                  className='text-ink mt-16 text-2xl font-light tracking-tight lg:text-3xl'
                  style={{ fontFamily: DISPLAY_FONT }}
                >
                  Related builds
                </h2>
                <div className='mt-6 grid gap-4 sm:grid-cols-2'>
                  {caseStudies.map(cs => (
                    <a
                      key={cs.slug}
                      href={`/case-study/${cs.slug}`}
                      className='group border-rule bg-surface hover:bg-surface-raised hover:border-rule-strong flex flex-col justify-between rounded-xl border p-5 transition-[color,background-color,border-color] duration-200'
                    >
                      <div>
                        <div className='flex items-center justify-between gap-3'>
                          <span className='text-ink-3 font-mono text-[11px] tracking-widest uppercase'>
                            {cs.platform ?? 'Automation'}
                          </span>
                          <ArrowUpRight
                            size={14}
                            strokeWidth={ICON_STROKE}
                            aria-hidden='true'
                            className='text-ink-3 group-hover:text-ink transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5'
                          />
                        </div>
                        <h3 className='text-ink mt-2.5 text-[15px] font-medium leading-snug'>
                          {cs.title ?? cs.slug}
                        </h3>
                        {cs.description && (
                          <p className='text-ink-2 mt-2 line-clamp-3 text-[13px] leading-relaxed'>{cs.description}</p>
                        )}
                      </div>
                    </a>
                  ))}
                </div>
              </>
            )}

            {/* Related writing */}
            {posts.length > 0 && (
              <>
                <h2
                  className='text-ink mt-16 text-2xl font-light tracking-tight lg:text-3xl'
                  style={{ fontFamily: DISPLAY_FONT }}
                >
                  Related writing
                </h2>
                <div className='mt-6 grid gap-4 sm:grid-cols-2'>
                  {posts.map(post => (
                    <a
                      key={post.slug}
                      href={`/blog/${post.slug}`}
                      className='group border-rule bg-surface hover:bg-surface-raised hover:border-rule-strong flex flex-col justify-between rounded-xl border p-5 transition-[color,background-color,border-color] duration-200'
                    >
                      <div>
                        <div className='flex items-center justify-between gap-3'>
                          <span className='text-ink-3 font-mono text-[11px] tracking-widest uppercase'>
                            {[post.category, post.readingTime].filter(Boolean).join(' · ')}
                          </span>
                          <ArrowUpRight
                            size={14}
                            strokeWidth={ICON_STROKE}
                            aria-hidden='true'
                            className='text-ink-3 group-hover:text-ink transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5'
                          />
                        </div>
                        <h3 className='text-ink mt-2.5 text-[15px] font-medium leading-snug'>
                          {post.title ?? post.slug}
                        </h3>
                      </div>
                    </a>
                  ))}
                </div>
              </>
            )}

            {/* Frequently asked questions */}
            {service.faqs.length > 0 && (
              <>
                <h2
                  className='text-ink mt-16 text-2xl font-light tracking-tight lg:text-3xl'
                  style={{ fontFamily: DISPLAY_FONT }}
                >
                  Frequently asked questions
                </h2>
                <div className='mt-6 space-y-4'>
                  {service.faqs.map(faq => (
                    <div key={faq.question} className='border-rule bg-surface rounded-xl border p-5'>
                      <h3 className='text-ink text-[15px] font-medium'>{faq.question}</h3>
                      <p className='text-ink-2 mt-2 text-[14px] leading-relaxed'>{faq.answer}</p>
                    </div>
                  ))}
                </div>
              </>
            )}

            {/* CTA */}
            <div className='border-rule bg-surface-raised mt-16 rounded-2xl border p-8 sm:p-10'>
              <h2 className='text-ink text-2xl font-light tracking-tight' style={{ fontFamily: DISPLAY_FONT }}>
                Think this is what you need?
              </h2>
              <p className='text-ink-2 mt-3 max-w-lg text-[14px] leading-relaxed'>
                Tell me the process and the systems involved. I will confirm whether this is the right fit and give you
                a fixed price.
              </p>
              <div className='mt-7 flex flex-wrap items-center gap-3'>
                <a
                  href='/contact'
                  className='group bg-ink text-ground hover:bg-ink/90 inline-flex items-center gap-3 rounded-full py-2 pr-2 pl-6 text-[14px] tracking-wide transition-colors'
                >
                  Request a quote
                  <span className='flex h-8 w-8 items-center justify-center rounded-full bg-white/15 transition-colors group-hover:bg-white/25'>
                    <ArrowUpRight size={14} strokeWidth={ICON_STROKE} aria-hidden='true' />
                  </span>
                </a>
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

          {/* Sidebar */}
          <aside className='space-y-5 lg:sticky lg:top-28'>
            {/* Tools */}
            <div className='border-rule bg-surface rounded-2xl border p-6'>
              <h2 className='text-ink-2 border-rule mb-4 border-b pb-3 font-mono text-[12px] tracking-widest'>
                TOOLS USED
              </h2>
              <div className='flex flex-wrap gap-1.5'>
                {service.tools.map(t => (
                  <span key={t} className='border-rule bg-ink/2 text-ink-2 rounded-md border px-2.5 py-1 text-[12px]'>
                    {t}
                  </span>
                ))}
              </div>
            </div>

            {/* Other services */}
            <div className='border-rule bg-surface rounded-2xl border p-6'>
              <h2 className='text-ink-2 border-rule mb-4 border-b pb-3 font-mono text-[12px] tracking-widest'>
                OTHER SERVICES
              </h2>
              <ul className='space-y-2'>
                {others.map(o => (
                  <li key={o.slug}>
                    <a
                      href={`/services/${o.slug}`}
                      className='group border-rule bg-surface-raised hover:border-rule-strong flex items-center justify-between gap-3 rounded-xl border px-4 py-3 transition-[color,background-color,border-color] duration-200'
                    >
                      <span className='text-ink-2 group-hover:text-ink text-[14px] transition-colors'>{o.short}</span>
                      <span className='bg-ink text-ground flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-transform group-hover:translate-x-0.5'>
                        <ArrowUpRight size={14} strokeWidth={ICON_STROKE} aria-hidden='true' />
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            {/* Availability */}
            <div className='border-rule bg-surface rounded-2xl border p-6'>
              <div className='flex items-center gap-2'>
                <span className='relative flex h-1.5 w-1.5'>
                  <span className='absolute -inset-1 animate-[pulse-dot_2s_ease-in-out_infinite] rounded-full bg-emerald-500/30' />
                  <span className='relative h-1.5 w-1.5 rounded-full bg-emerald-500' />
                </span>
                <span className='text-ink-2 font-mono text-[12px] tracking-widest'>AVAILABLE</span>
              </div>
              <p className='text-ink-2 mt-3 text-[14px] leading-relaxed'>
                {PROFILE.name}, {PROFILE.title}, {PROFILE.location}.
              </p>
              <a
                href='/#portfolio'
                className='text-ink-2 hover:text-ink mt-4 inline-flex items-center gap-2 text-[13px] transition-colors'
              >
                See examples
                <ArrowUpRight size={14} strokeWidth={ICON_STROKE} aria-hidden='true' />
              </a>
            </div>
          </aside>
        </div>
      </section>

      <SiteFooter />
      <ChatWidget />
    </div>
  )
}
