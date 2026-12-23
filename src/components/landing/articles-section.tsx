'use client'

import { ArrowRight } from 'lucide-react'

import type { PostMetadata } from '@/lib/posts'
import { SectionIntro } from '@/components/landing/section-intro'
import { CONTAINER, DISPLAY_FONT, ICON_STROKE, rise, SECTION, useInView } from '@/components/landing/motion'

/**
 * The three newest articles as plain links. They were picture cards with an
 * author, a date, a category and a summary each (until 2026-12-24); this close
 * to the booking a reader only needs the title, and /blog has the rest.
 */
export function ArticlesSection({ posts }: { posts: PostMetadata[] }) {
  const { ref, inView } = useInView<HTMLUListElement>(0.06)

  // Nothing to show yet: render nothing rather than an empty shelf.
  if (!posts.length) return null

  return (
    <section id='articles' className={SECTION}>
      <div className={CONTAINER}>
        <div className='mb-9 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between'>
          <SectionIntro
            margin=''
            titleClassName='text-[clamp(1.75rem,3vw,2.5rem)]'
            title={'Notes on building automation that doesn\u2019t break'}
          />

          <a
            href='/blog'
            className='tap-area text-ink-2 hover:text-ink inline-flex shrink-0 items-center gap-2 text-[14px] transition-colors'
          >
            All articles
            <ArrowRight size={14} strokeWidth={ICON_STROKE} aria-hidden='true' />
          </a>
        </div>

        <ul ref={ref} className='grid gap-x-12 gap-y-2 md:grid-cols-3'>
          {posts.slice(0, 3).map((post, index) => (
            <li key={post.slug} style={rise(inView, index * 80)}>
              <a href={`/blog/${post.slug}`} className='group block py-3'>
                <h3
                  className='text-ink text-[19px] leading-snug font-light tracking-tight underline decoration-transparent underline-offset-4 transition-colors group-hover:decoration-[var(--accent)]'
                  style={{ fontFamily: DISPLAY_FONT }}
                >
                  {post.title}
                </h3>
                <p className='text-ink-2 mt-2 text-[13px]'>
                  {[post.category, post.readingTime].filter(Boolean).join(' · ')}
                </p>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
