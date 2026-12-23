'use client'

import { memo, useCallback, useEffect, useRef, useState } from 'react'

import { IntroAnimation } from '@/components/landing/intro-animation'
import { BlossomStoryBackground } from '@/components/landing/blossom-story-background'
import { FooterReveal } from '@/components/landing/footer-reveal'
import { SiteNav } from '@/components/landing/site-nav'
import { SiteFooter } from '@/components/landing/site-footer'
import { HeroSection } from '@/components/landing/hero-section'
import { ProofStrip } from '@/components/landing/proof-strip'
import { IntroSection } from '@/components/landing/intro-section'
import { ProjectsSection } from '@/components/landing/projects-section'
import { ServicesSection } from '@/components/landing/services-section'
import { EngagementSection } from '@/components/landing/engagement-section'
import { SavingsCalculatorSection } from '@/components/landing/savings-calculator'
import { BeforeAfterSection } from '@/components/landing/before-after-section'
import { ArticlesSection } from '@/components/landing/articles-section'
import { FaqSection } from '@/components/landing/faq-section'
import { StorySection } from '@/components/landing/story-section'
import { ContactSection } from '@/components/landing/contact-section'
import { TestimonialsSection } from '@/components/landing/testimonials-section'
import { ChatWidget } from '@/components/landing/chat-widget'
import { ParticleField } from '@/components/landing/particle-field'
import { OffscreenLoopPause } from '@/components/landing/offscreen-loop-pause'
import { SmoothScroll } from '@/components/landing/smooth-scroll'
import { PAGE } from '@/components/landing/motion'

import type { CaseStudyMetadata } from '@/lib/case-studies'
import type { PostMetadata } from '@/lib/posts'

/**
 * Everything under the opening chapter.
 *
 * Memoised, because releasing the hero is state on the page: without this,
 * the end of the intro re-rendered every section in the frame the
 * headline starts to move.
 *
 * Do not wrap these in Suspense to split the hydration. React then ships each
 * section as a hidden block that a script moves into place, so the page has no
 * readable content below the hero until that script has run.
 */
const Chapters = memo(function Chapters({
  caseStudies,
  posts
}: {
  caseStudies: CaseStudyMetadata[]
  posts: PostMetadata[]
}) {
  return (
    <>
      {/* The story sits between the promise and the proof: what the
          problem feels like, what the system does, what comes back. */}
      <StorySection systemCount={caseStudies.length} />

      {/* The story's hours, counted: one weekly task by hand and automated. */}
      <BeforeAfterSection />

      {/* The same sum with the reader's own numbers, while it is fresh. */}
      <SavingsCalculatorSection />

      {/* The work follows the story it sets up ("7 systems · See
      examples"), then the person behind it. With the biography and
      career first, the projects started more than halfway down a
      long page, and visitors arriving from Upwork come for proof. */}
      <ProjectsSection caseStudies={caseStudies} />
      <IntroSection systemCount={caseStudies.length} />
      <ServicesSection home />

      {/* The one place the homepage explains audit, build and retainer. The
          six steps inside them are on /services (#process), which this links to. */}
      <EngagementSection home />

      {/* Corroboration immediately before the offer. Clearly labelled
      layout placeholders remain until approved client words arrive. */}
      <TestimonialsSection />

      <ArticlesSection posts={posts} />

      {/* The four questions most likely to stop a booking, just above
      the form. All of them, with the FAQPage markup, are on /services. */}
      <FaqSection essentialOnly />
      <ContactSection />
    </>
  )
})

// ── Page ─────────────────────────────────────────────────────────────────────

export function PortfolioSections({ caseStudies, posts }: { caseStudies: CaseStudyMetadata[]; posts: PostMetadata[] }) {
  const coverRef = useRef<HTMLDivElement>(null)
  const footerRef = useRef<HTMLDivElement>(null)
  const [heroReady, setHeroReady] = useState(false)
  const handleIntroDone = useCallback(() => setHeroReady(true), [])

  // The process moved to /services (2026-12-24). A hash never reaches the
  // server, so links saved before then are sent on from here.
  useEffect(() => {
    if (window.location.hash === '#process') window.location.replace('/services#process')
  }, [])

  return (
    <div id='top' className={PAGE}>
      <SmoothScroll />
      <IntroAnimation onDone={handleIntroDone} />
      <SiteNav />

      {/* The whole page, hero included, sits in one autumn environment. The
          wrapper is the positioning context; the video and canvases are sticky
          inside it so one viewport of pixels covers the whole scroll range. */}
      <div ref={coverRef} className='blossom-story-root relative isolate z-20'>
        <BlossomStoryBackground heroReady={heroReady} />

        {/* The opening chapter: hero and proof, on the autumn scene. */}
        <div className='relative z-10'>
          <HeroSection ready={heroReady} />
          <ProofStrip systemCount={caseStudies.length} />
        </div>

        <ParticleField className='z-[25]' />

        <div className='relative z-30'>
          <div className='story-content relative'>
            <div className='relative z-10'>
              <Chapters caseStudies={caseStudies} posts={posts} />
            </div>
          </div>
        </div>
      </div>

      <div ref={footerRef} className='chapter-footer relative z-10' data-chapter='footer'>
        <div className='chapter-footer-inner' data-footer-reveal-inner>
          <SiteFooter />
        </div>
        <div className='chapter-scrim-footer' data-footer-reveal-scrim aria-hidden='true' />
      </div>

      <FooterReveal coverRef={coverRef} footerRef={footerRef} />
      <ChatWidget />
      <OffscreenLoopPause />
    </div>
  )
}
