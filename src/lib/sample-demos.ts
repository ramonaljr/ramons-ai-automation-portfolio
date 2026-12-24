/**
 * Standalone catalog for the ten concept websites hosted on the isolated
 * `demos.ramonvallejera.com` origin. Every link points straight to that host
 * with no redirect hop through the main site.
 */

export const DEMO_ORIGIN = 'https://demos.ramonvallejera.com'

export type DemoCategory = 'home-local' | 'health-beauty' | 'hospitality' | 'b2b-retail'

export type DemoCategoryFilter = 'all' | DemoCategory

export type DemoTierId = 'premium' | 'basic' | 'funnel' | 'crm'

export type SampleDemo = {
  id: string
  number: string
  slug: string
  industry: string
  category: DemoCategory
  brand: string
  summary: string
  highlights: [string, string, string]
  preview: string
  previewAlt: string
}

export type DemoTier = {
  id: DemoTierId
  label: string
  shortLabel: string
  suffix: string
  description: string
}

export type PackageLayer = {
  number: string
  tag: string
  title: string
  description: string
  includes: string[]
  featured?: boolean
}

export const DEMO_TIERS: DemoTier[] = [
  {
    id: 'premium',
    label: 'Premium Website',
    shortLabel: 'Premium',
    suffix: '',
    description: 'Full editorial layout with custom motion, interactive sections, and stronger visual hierarchy.'
  },
  {
    id: 'basic',
    label: 'Basic Website',
    shortLabel: 'Basic',
    suffix: '/basic',
    description: 'Clean, fast multi-section site focused on clear copy, mobile polish, and direct inquiries.'
  },
  {
    id: 'funnel',
    label: 'Funnel + CRM',
    shortLabel: 'Funnel + CRM',
    suffix: '/funnel',
    description: 'Conversion-focused landing funnel wired to lead intake, qualification, and follow-up stages.'
  },
  {
    id: 'crm',
    label: 'CRM Dashboard',
    shortLabel: 'CRM View',
    suffix: '/funnel?view=crm',
    description: 'Interactive pipeline view previewing captured leads, stage movement, and booked appointments.'
  }
]

export const DEMO_CATEGORIES: { id: DemoCategoryFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'home-local', label: 'Home & Local' },
  { id: 'health-beauty', label: 'Health & Beauty' },
  { id: 'hospitality', label: 'Hospitality' },
  { id: 'b2b-retail', label: 'B2B & Retail' }
]

/**
 * Best client industries first, as Ramon chose. The first site gets the large card on the homepage and on
 * /demos, and `number` is printed on each card, so renumber when reordering.
 */
export const SAMPLE_DEMOS: SampleDemo[] = [
  {
    id: 'solar',
    number: '01',
    slug: 'solar-demo',
    industry: 'Solar & Clean Energy',
    category: 'home-local',
    brand: 'Solvale Solar',
    summary:
      'Residential and commercial solar build featuring savings estimates, battery backup options, and a guided quote path.',
    highlights: ['Savings estimator', 'Battery & EV', '24h flow'],
    preview: '/images/demos/solar.webp',
    previewAlt: 'Solvale Solar sample website showing a solar array hero with savings estimate and project CTAs.'
  },
  {
    id: 'dental',
    number: '02',
    slug: 'dental-demo',
    industry: 'Dental Practice',
    category: 'health-beauty',
    brand: 'Vela Dental Studio',
    summary:
      'Patient-friendly clinic site pairing reassuring photography with hours, treatment overview, and direct appointment booking.',
    highlights: ['Service marquee', 'New patient card', 'Easy booking'],
    preview: '/images/demos/dental.webp',
    previewAlt: 'Vela Dental Studio sample website showing a modern clinic interior and appointment booking button.'
  },
  {
    id: 'real-estate',
    number: '03',
    slug: 'real-estate-demo',
    industry: 'Real Estate',
    category: 'home-local',
    brand: 'Fugari Realty',
    summary:
      'Estate agency website with home listings, measured floor plans, neighborhood guides and a clear way to book a viewing.',
    highlights: ['Home listings', 'Floor plans', 'Book a viewing'],
    preview: '/images/demos/real-estate.webp',
    previewAlt: 'Fugari Realty sample website showing a modern hillside home at dusk and a book a viewing button.'
  },
  {
    id: 'accounting',
    number: '04',
    slug: 'accounting-demo',
    industry: 'Professional Services',
    category: 'b2b-retail',
    brand: 'Aldergate Advisory',
    summary:
      'Tax and advisory firm website with clear services and an easy way to book a first call. Also suits law firms and consultants.',
    highlights: ['Advisory tracks', 'Tax clarity', '30-min booking'],
    preview: '/images/demos/accounting.webp',
    previewAlt: 'Aldergate Advisory sample website featuring financial advisors reviewing numbers on a tablet.'
  },
  {
    id: 'medspa',
    number: '05',
    slug: 'medspa-demo',
    industry: 'MedSpa & Skincare',
    category: 'health-beauty',
    brand: 'Solene Aesthetics',
    summary:
      'Warm clinical aesthetic site centered on 1:1 consultations, personalised treatment plans, and calm trust signals.',
    highlights: ['Consult flow', 'Treatment menu', 'Trust cues'],
    preview: '/images/demos/medspa.webp',
    previewAlt: 'Solene Aesthetics sample website with a soft terracotta hero, portrait, and consultation card.'
  },
  {
    id: 'hotel',
    number: '06',
    slug: 'hotel-demo',
    industry: 'Hotel & Resort',
    category: 'hospitality',
    brand: 'Saltmere',
    summary:
      'Island resort website where guests pick dates, see a nightly rate and browse villas, dining, spa and experiences.',
    highlights: ['Live rate check', 'Rooms & villas', 'Dining & spa'],
    preview: '/images/demos/hotel.webp',
    previewAlt:
      'Saltmere hotel and resort sample website showing a lagoon pool hero with a date and guest booking card.'
  },
  {
    id: 'restaurant',
    number: '07',
    slug: 'restaurant-demo',
    industry: 'Restaurant Group',
    category: 'hospitality',
    brand: 'Cendrelle',
    summary:
      'Candlelit restaurant website for three locations, with menus, table booking, private dining and gift cards.',
    highlights: ['Table booking', 'Private dining', '3 locations'],
    preview: '/images/demos/restaurant.webp',
    previewAlt:
      'Cendrelle restaurant sample website showing a candlelit dining room, three locations and a booking button.'
  },
  {
    id: 'salon',
    number: '08',
    slug: 'salon-demo',
    industry: 'Hair & Grooming',
    category: 'health-beauty',
    brand: 'Marlowe Studio',
    summary:
      'Refined studio site showcasing signature cuts, most-booked services, stylist profiles, and quick chair reservations.',
    highlights: ['Top services', 'Stylist showcase', 'Chair booking'],
    preview: '/images/demos/salon.webp',
    previewAlt: 'Marlowe Studio hair salon sample website showing editorial photography and featured booking card.'
  },
  {
    id: 'retail',
    number: '09',
    slug: 'retail-demo',
    industry: 'Fashion & Retail',
    category: 'b2b-retail',
    brand: 'Kaeva Atelier',
    summary:
      'Minimalist apparel storefront built around editorial lookbooks, featured new arrivals, and a clean shopping bag flow.',
    highlights: ['Editorial hero', 'Featured drops', 'Quick add bag'],
    preview: '/images/demos/retail.webp',
    previewAlt: 'Kaeva Atelier fashion retail sample website displaying a dark neutral lookbook hero and product card.'
  },
  {
    id: 'cafe',
    number: '10',
    slug: 'cafe-demo',
    industry: 'Café & Coworking',
    category: 'hospitality',
    brand: 'Hearth & Desk',
    summary:
      'Multi-location coffee bar and coworking space highlighting day passes, meeting rooms, amenities, and seat reservations.',
    highlights: ['Desk passes', 'Meeting rooms', '3 locations'],
    preview: '/images/demos/cafe.webp',
    previewAlt:
      'Hearth & Desk café and coworking sample website showing a split editorial hero with interior photography.'
  }
]

export const PACKAGE_LAYERS: PackageLayer[] = [
  {
    number: '01',
    tag: 'Base tier',
    title: 'Basic Website',
    description: 'A sharp, responsive website that gives visitors clear answers and a direct way to reach you.',
    includes: ['Core landing & service sections', 'Mobile-first responsive layout', 'Lead capture form & direct CTAs']
  },
  {
    number: '02',
    tag: 'Flagship tier',
    title: 'Premium Website',
    description: 'Custom art direction, editorial typography, interactive blocks, and purposeful motion throughout.',
    includes: [
      'Bespoke visual hierarchy & copy flow',
      'Scroll choreography & micro-interactions',
      'Interactive calculators or previews'
    ],
    featured: true
  },
  {
    number: '03',
    tag: 'Add-on',
    title: 'Funnel & CRM',
    description: 'Pair your site with a dedicated conversion funnel and structured CRM pipeline.',
    includes: ['Offer-specific landing funnel', 'Calendar booking & qualification', 'Pipeline stages & follow-up view']
  },
  {
    number: '04',
    tag: 'Add-on',
    title: 'Automation via n8n, Zapier, or Make',
    description: 'Connect every form, call, and booking to the tools your team already relies on behind the scenes.',
    includes: [
      'Instant lead routing & SMS/email replies',
      'CRM sync & duplicate checks',
      'Alerts, reminders & reporting'
    ]
  }
]

export function demoHref(slug: string, suffix = '') {
  return `${DEMO_ORIGIN}/${slug}${suffix}`
}

export type ServiceDemo = { kind: string; title: string; description: string; href: string }

/** Live demos shown on a service page, keyed by service slug. A service without a match shows none. */
export const SERVICE_DEMOS: Record<string, ServiceDemo[]> = {
  'lead-crm-automation': [
    {
      kind: 'Lead funnel',
      title: 'Solvale Solar quote funnel',
      description: 'The page a visitor fills in: one offer, a few questions, then a booking.',
      href: demoHref('solar-demo', '/funnel')
    },
    {
      kind: 'CRM view',
      title: 'Solvale Solar pipeline',
      description: 'The sales side: sample leads, the stages they move through and the follow-ups.',
      href: demoHref('solar-demo', '/funnel?view=crm')
    }
  ],
  'finance-automation': [
    {
      kind: 'Sample website',
      title: 'Aldergate Advisory',
      description: 'A made-up accounting firm: services, client intake and booking a first call.',
      href: demoHref('accounting-demo')
    },
    {
      kind: 'CRM view',
      title: 'Aldergate Advisory pipeline',
      description: 'Where new client enquiries land, with sample records at each stage.',
      href: demoHref('accounting-demo', '/funnel?view=crm')
    }
  ]
}
