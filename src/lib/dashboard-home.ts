/**
 * Remembers which private dashboard the owner used last, so signing in lands there directly instead of
 * on the chooser. Mission Control is the default. Stored in this browser only.
 */
export type DashboardHome = 'client-desk' | 'mission-control' | 'pipeline'

const STORAGE_KEY = 'rv:last-dashboard'

const PATHS: Record<DashboardHome, string> = {
  'client-desk': '/dashboard',
  'mission-control': '/dashboards/mission-control',

  // Leads & Pipeline is a tab of Client Desk.
  pipeline: '/dashboard#leads'
}

export function rememberDashboard(home: DashboardHome) {
  try {
    window.localStorage.setItem(STORAGE_KEY, home)
  } catch {
    // Private mode or storage switched off: signing in falls back to the default dashboard.
  }
}

export function lastDashboardPath(): string {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)

    if (stored === 'client-desk' || stored === 'mission-control' || stored === 'pipeline') return PATHS[stored]
  } catch {
    // Fall through to the default.
  }

  return PATHS['mission-control']
}
