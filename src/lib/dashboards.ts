import type { DashboardHome } from './dashboard-home'

export interface Dashboard {
  id: 'mission-control' | 'client-desk' | 'vallejera-capital'
  name: string
  detail: string
  href: string

  /** Set when signing in here should land on this dashboard next time. Vallejera Capital has its own sign-in. */
  remember?: DashboardHome
}

/**
 * The dashboards every switcher lists, in this order. Client Desk (public/dashboard/index.html) and Vallejera
 * Capital (its own repository, dashboard/src/dashboards.ts) keep a copy, so change all three together.
 */
export const DASHBOARDS: readonly Dashboard[] = [
  {
    id: 'mission-control',
    name: 'Mission Control',
    detail: 'AI agents, pipeline & operations',
    href: '/dashboards/mission-control',
    remember: 'mission-control'
  },
  {
    id: 'client-desk',
    name: 'Client Desk',
    detail: 'Projects, playbook, board & ideas',
    href: '/dashboard',
    remember: 'client-desk'
  },
  {
    id: 'vallejera-capital',
    name: 'Vallejera Capital',
    detail: 'Charts, trading plan & journal',
    href: 'https://vallejera-capital.vercel.app/app/'
  }
]
