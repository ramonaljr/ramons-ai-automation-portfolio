import type { CaseStudyMetadata } from '@/lib/case-studies'

/**
 * Each project's accent, used for its eyebrow, outcome figure and the ring on
 * its selected thumbnail, on the card and in the dialog alike. Hues are
 * unchanged from the original set; lightness is solved so every tone clears
 * 4.5:1 on the white panel at 12px. The previous values ran 3.2–4.1:1, so the
 * THE CHALLENGE / THE SYSTEM labels failed AA on all six projects, not just
 * some. Chroma is trimmed only where the darker lightness pushed a hue out of
 * sRGB gamut.
 */
export const WORK_TONES: Record<string, string> = {
  'hr-evaluation-assistant': 'oklch(0.55 0.12 300)',
  'order-stock-check': 'oklch(0.55 0.11 112)',
  'ai-appointment-setter': 'oklch(0.571 0.13 326)',
  'ai-prospecting-apollo': 'oklch(0.562 0.13 274)',
  'ai-invoice-processing-approval': 'oklch(0.572 0.14 24)',
  'solar-lead-scoring-follow-up': 'oklch(0.562 0.12 68)',
  'hotel-employee-onboarding': 'oklch(0.538 0.095 218)',
  'ai-unpaid-invoice-reminders': 'oklch(0.542 0.11 158)',
  'airtable-crm-lead-engagement': 'oklch(0.555 0.13 352)',
  'gmail-attachment-filing': 'oklch(0.545 0.09 192)',
  'ai-customer-support-agent': 'oklch(0.55 0.12 250)',
  'ai-content-repurposing': 'oklch(0.555 0.13 8)',
  'ai-meeting-notes-sops': 'oklch(0.555 0.13 288)',
  'weekly-business-report': 'oklch(0.545 0.1 236)',
  'ai-review-replies': 'oklch(0.56 0.13 46)',
  'ai-proposal-builder': 'oklch(0.545 0.11 138)'
}

export type WorkView = {
  key: 'canvas' | 'map' | 'interface'
  label: string
  src: string
  alt: string

  /** A canvas drawn light, whose thumbnail should not be inverted. */
  light?: boolean

  /**
   * What the card shows in place of `src`. A full process map scaled to a
   * 410px card set its labels at about 3px; the card file keeps one row per
   * stage with its name and apps, and the dialog still opens the full map.
   */
  cardSrc?: string
}

/**
 * Two views per project, both of the build itself: the process map and the
 * workflow as it stands in the tool. Shared by the card and the dialog.
 *
 * A third, photographed "scene" view was dropped: the photos were stock desks
 * named for an older set of projects, and a desk proves nothing a stock
 * library could not sell you. Every view here has to show this project.
 *
 * The map leads, so it is what both the card and the dialog open on. A
 * project missing an asset simply shows fewer views; the array is built from
 * what exists rather than assuming both always will.
 */
export function workViews(cs: CaseStudyMetadata): WorkView[] {
  const platform = cs.platform ?? 'Workflow'
  const name = cs.title ?? cs.slug
  const mockup = cs.heroImage ?? cs.image

  const candidates: (WorkView | null)[] = [
    // Only an SVG canvas can run; a raster process map is shown as a picture.
    cs.workflowImage
      ? {
          key: cs.workflowImage.endsWith('.svg') ? 'canvas' : 'map',
          label: cs.canvasLabel ?? `${platform} canvas`,
          light: cs.canvasTheme === 'light',
          src: cs.workflowImage,
          cardSrc: cs.workflowImage.endsWith('-map.svg')
            ? cs.workflowImage.replace(/-map\.svg$/, '-card.svg')
            : undefined,
          alt: `${cs.canvasLabel ?? `${platform} workflow canvas`} for ${name}`
        }
      : null,
    mockup
      ? {
          key: 'interface',
          label: cs.heroLabel ?? 'Interface',
          src: mockup,
          alt: cs.heroLabel ? `${cs.heroLabel} of ${name}` : `Interface mockup for ${name}`
        }
      : null
  ]

  return candidates.filter((view): view is WorkView => view !== null)
}

/**
 * The order Ramon chose for the work section: strongest first. The first entry
 * matters most, because with 16 projects its card takes the full top row.
 */
export const WORK_ORDER: string[] = [
  'ai-customer-support-agent',
  'ai-invoice-processing-approval',
  'solar-lead-scoring-follow-up',
  'ai-appointment-setter',
  'ai-prospecting-apollo',
  'ai-proposal-builder',
  'ai-unpaid-invoice-reminders',
  'weekly-business-report',
  'hr-evaluation-assistant',
  'hotel-employee-onboarding',
  'airtable-crm-lead-engagement',
  'ai-meeting-notes-sops',
  'order-stock-check',
  'gmail-attachment-filing',
  'ai-review-replies',
  'ai-content-repurposing'
]

/**
 * Sorts projects by `WORK_ORDER`. A project missing from the list still shows,
 * after the listed ones and newest first, because the sort is stable and
 * `getCaseStudies` orders by date. Shared by the homepage work section and the
 * "next project" links on each case study.
 */
export function orderWork(caseStudies: CaseStudyMetadata[]) {
  const place = (cs: CaseStudyMetadata) => {
    const index = WORK_ORDER.indexOf(cs.slug)

    return index === -1 ? WORK_ORDER.length : index
  }

  return [...caseStudies].sort((a, b) => place(a) - place(b))
}

/**
 * The project's film when it is hosted here, so it can play in place. A Loom
 * or other outside link is not a film in this sense and stays a plain link.
 */
export const filmOf = (cs: CaseStudyMetadata) => {
  const url = cs.videoUrl?.trim()

  return url && url.endsWith('.mp4') ? url : null
}

const YOUTUBE_ID =
  /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/))([A-Za-z0-9_-]{11})/

/**
 * A recorded YouTube walkthrough for the project, parsed into its privacy-enhanced
 * embed URL and its direct watch URL for the frame header link.
 */
export const walkthroughOf = (cs: CaseStudyMetadata) => {
  const url = cs.videoUrl?.trim()

  if (!url) return null

  const match = YOUTUBE_ID.exec(url)

  if (!match) return null

  const id = match[1]

  return {
    id,
    watchUrl: `https://youtu.be/${id}`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0`
  }
}
