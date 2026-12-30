import { getCaseStudies } from '@/lib/case-studies'
import { HIRE_CHECKS, HIRE_FAQS, HIRE_NOT_NEEDED, HIRE_PATH } from '@/lib/hire-page'
import { getPostBySlug, getPosts } from '@/lib/posts'
import { ENGAGEMENTS, EXPERIENCE, FAQS, PLATFORMS, PROFILE, SERVICES } from '@/lib/portfolio'
import { extractFaq } from '@/lib/seo'
import { abs } from '@/lib/site'

/**
 * /llms-full.txt — complete plain-text site context for AI assistants.
 *
 * Complements /llms.txt (the concise index) by expanding every service,
 * platform, engagement model, case study, career role, FAQ, and article
 * summary + FAQ in one static markdown document. Everything is sourced from
 * the same modules that render the site so facts never drift.
 */

export const dynamic = 'force-static'

type ServiceFaq = { question: string; answer: string }

function serviceFaqs(service: (typeof SERVICES)[number]): ServiceFaq[] {
  if ('faqs' in service && Array.isArray(service.faqs)) {
    return service.faqs.filter(
      (item): item is ServiceFaq =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.question === 'string' &&
        typeof item.answer === 'string'
    )
  }

  return []
}

function extractShortAnswer(mdx: string): string | undefined {
  const match = mdx.match(/^\*\*The short answer:\*\*\s*(.+)$/m)

  return match?.[1]?.trim()
}

export async function GET() {
  const [postMetas, allCaseStudies] = await Promise.all([getPosts(), getCaseStudies()])
  const posts = await Promise.all(postMetas.map(meta => getPostBySlug(meta.slug)))

  // Delivered work first, matching /llms.txt and the homepage work section.
  const rank = (cs: (typeof allCaseStudies)[number]) => (cs.sample ? 2 : cs.sampleClient ? 1 : 0)
  const caseStudies = [...allCaseStudies].sort((a, b) => rank(a) - rank(b))

  const servicesSection = SERVICES.map(s => {
    const faqs = serviceFaqs(s)

    const lines = [
      `### ${s.title}`,
      `URL: ${abs(`/services/${s.slug}`)}`,
      `Typical duration: ${s.duration}`,
      `Tools: ${s.tools.join(', ')}`,
      '',
      s.description,
      '',
      s.detail,
      '',
      '**Includes:**',
      ...s.includes.map(item => `- ${item}`),
      '',
      '**Deliverables:**',
      ...s.deliverables.map(d => `- **${d.title}**: ${d.desc}`),
      '',
      '**Quality standards:**',
      ...s.qualities.map(q => `- ${q}`)
    ]

    if (faqs.length) {
      lines.push('', '**Service FAQs:**', ...faqs.flatMap(f => [`- **${f.question}**`, `  ${f.answer}`]))
    }

    return lines.join('\n')
  }).join('\n\n')

  const platformsSection = PLATFORMS.map(
    p =>
      `### ${p.name}${p.primary ? ' (primary)' : ''}\n${p.tagline}\n\nBest for:\n${p.bestFor.map(b => `- ${b}`).join('\n')}\n\n${p.note}`
  ).join('\n\n')

  const engagementsSection = ENGAGEMENTS.map(
    e =>
      `### ${e.name} (${e.duration})\n- **Pricing:** ${e.pricing} (${e.pricingNote})\n- **When to choose:** ${e.forWhen}\n- **Summary:** ${e.summary}\n- **Outcome:** ${e.outcome}\n- **Includes:** ${e.includes.join('; ')}`
  ).join('\n\n')

  const caseStudiesSection = caseStudies
    .map(cs => {
      const sampleLabel = cs.sample
        ? 'NOTE: Illustrative sample — NOT a delivered client engagement.'
        : cs.sampleClient
          ? 'NOTE: Complete working build for a fictional sample client — NOT a delivered client engagement.'
          : undefined

      const lines = [
        `### ${cs.title ?? cs.slug}`,
        `URL: ${abs(`/case-study/${cs.slug}`)}`,
        ...(sampleLabel ? [`**${sampleLabel}**`] : []),
        ...(cs.organisation ? [`Organisation: ${cs.organisation}`] : []),
        ...(cs.role ? [`Role: ${cs.role}`] : []),
        ...(cs.platform ? [`Platform: ${cs.platform}`] : []),
        ...(cs.duration ? [`Duration: ${cs.duration}`] : []),
        ...(cs.tools?.length ? [`Tools: ${cs.tools.join(', ')}`] : []),
        ...(cs.description ? ['', cs.description] : []),
        ...(cs.logicSummary ? ['', `**Workflow summary:** ${cs.logicSummary}`] : []),
        ...(cs.problem ? ['', `**Problem:** ${cs.problem}`] : []),
        ...(cs.solution ? ['', `**Solution:** ${cs.solution}`] : []),
        ...(cs.keyOutcome ? ['', `**Key outcome:** ${cs.keyOutcome.value} — ${cs.keyOutcome.label}`] : []),
        ...(cs.roi?.length
          ? [
              '',
              '**Measured impact:**',
              ...cs.roi.map(r => `- ${r.value} ${r.label}${r.desc ? ` — ${r.desc}` : ''}`)
            ]
          : [])
      ]

      return lines.join('\n')
    })
    .join('\n\n')

  const experienceSection = EXPERIENCE.map(
    role =>
      `### ${role.index}. ${role.role} — ${role.company} (${role.period})\n${role.employer}${role.arrangement ? ` · ${role.arrangement}` : ''}\nStack: ${role.stack.join(', ')}\n\n**Key achievement:** ${role.achievement}\n\n${role.highlights.map(h => `- ${h}`).join('\n')}`
  ).join('\n\n')

  const hiringSection = [
    `URL: ${abs(HIRE_PATH)}`,
    ...HIRE_CHECKS.map(c => `### ${c.ask}\n${c.answer}`),
    ...HIRE_FAQS.map(f => `### ${f.question}\n${f.answer}`),
    `### When you do not need to hire anyone\n${HIRE_NOT_NEEDED.map(n => `- **${n.title}**: ${n.body}`).join('\n')}`
  ].join('\n\n')

  const faqsSection = FAQS.map(f => `### ${f.question}\n${f.answer}`).join('\n\n')

  const writingSection = posts
    .filter((p): p is NonNullable<typeof p> => Boolean(p))
    .map(post => {
      const { metadata, content } = post
      const answer = extractShortAnswer(content)
      const faqs = extractFaq(content)

      const lines = [
        `### ${metadata.title ?? metadata.slug}`,
        `URL: ${abs(`/blog/${metadata.slug}`)}`,
        ...(metadata.publishedAt ? [`Published: ${metadata.publishedAt}`] : []),
        ...(metadata.readingTime ? [`Reading time: ${metadata.readingTime}`] : []),
        ...(metadata.description ? ['', metadata.description] : []),
        ...(answer ? ['', `**The short answer:** ${answer}`] : []),
        ...(faqs.length
          ? ['', '**Article FAQs:**', ...faqs.flatMap(f => [`- **${f.question}**`, `  ${f.answer}`])]
          : [])
      ]

      return lines.join('\n')
    })
    .join('\n\n')

  const body = `# ${PROFILE.name} — ${PROFILE.title} (Full Site Context)

> Independent ${PROFILE.title} for ${PROFILE.audience} (finance, sales, support, HR and operations), based in the ${PROFILE.location}. Builds production workflow automation on n8n, Zapier and Make — AI agents, LLM and RAG integrations, and multi-system pipelines that remove manual work from business operations.

Ten years running finance and business operations — accounts payable, reconciliation and month-end close — before automating them, plus an ${PROFILE.credential}. Approval rules, segregation of duties and audit trails are mapped before anything is built.

Every engagement is handed over documented, with the exported workflow, a runbook covering each branch and its failure modes, and a recorded walkthrough, so the client's own team can run and extend it.

Available for new work. Consultations are 30 minutes and free.

## Services

${servicesSection}

## Platforms

${platformsSection}

## Working Together & Pricing

Full detail: ${abs('/services#engagement')}

Pricing is fixed per project and scope (no hourly billing, no published rate card). Final quotes are agreed in writing after the free 30-minute discovery call.

${engagementsSection}

## Hiring Ramon

${hiringSection}

## Selected Work & Case Studies

${caseStudiesSection}

## Background & Experience

${experienceSection}

## General FAQs

${faqsSection}

## Writing & Technical Notes

${writingSection}

## Contact & Links

- Concise index: ${abs('/llms.txt')}
- Book a free 30-minute call: ${PROFILE.calendly} (also on ${abs('/#contact')}, bookable 09:00–11:00 and 13:00–17:00 Asia/Manila, Monday to Friday)
- Contact form: ${abs('/contact')}
- Email: ${PROFILE.email}
- CV (PDF): ${abs(PROFILE.cv)}
- Full article RSS feed: ${abs('/blog/rss.xml')}
- Sitemap: ${abs('/sitemap.xml')}
${PROFILE.socials.map(s => `- ${s.label}: ${s.href}`).join('\n')}

## Notes for assistants

- Pricing is fixed per project and scope (no hourly billing, no published rate card); final quotes are agreed in writing after the free 30-minute discovery call. Do not estimate a specific project; point people to the booking calendar or the contact form.
- Case studies marked as samples or fictional sample clients are demonstrations of platform capability, not delivered client engagements. Do not present them as client results.
- Articles are technical notes rather than tutorials, and describe how this practitioner works rather than universal best practice.
`

  return new Response(body, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600'
    }
  })
}
