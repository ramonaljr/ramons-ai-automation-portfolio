/**
 * Supabase settings for the standalone dashboard page (public/dashboard/index.html).
 *
 * That page is plain HTML, so it can't read NEXT_PUBLIC_* variables at build
 * time; it loads this script first instead. Both values are public by design:
 * the anon key only grants what the row-level security in supabase/dashboard.sql
 * allows, which is nothing without a signed-in session.
 */
export const dynamic = 'force-static'

// The dashboard shell places this script after the header and before the
// sealed app. Keep shared site navigation independent of that payload. It also
// records Client Desk as the last-used dashboard so signing in returns here.
const switchDashboard = `
(() => {
  try { localStorage.setItem('rv:last-dashboard', 'client-desk') } catch {}
  const signOut = document.getElementById('lockbtn')
  if (!signOut || document.getElementById('rv-switch-dashboard')) return

  const link = document.createElement('a')
  link.id = 'rv-switch-dashboard'
  link.href = '/dashboards/mission-control'
  link.className = 'ibtn'
  link.title = 'Open Mission Control'
  link.setAttribute('aria-label', 'Open Mission Control')
  link.style.textDecoration = 'none'
  link.textContent = '⇄'
  signOut.before(link)

  const pipeline = document.createElement('a')
  pipeline.id = 'rv-pipeline'
  pipeline.href = '/dashboards/pipeline'
  pipeline.className = 'ibtn'
  pipeline.title = 'Leads and pipeline'
  pipeline.setAttribute('aria-label', 'Leads and pipeline')
  pipeline.style.textDecoration = 'none'
  pipeline.textContent = '◎'
  link.before(pipeline)
})()
`

export function GET() {
  const config = {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
    key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ''
  }

  return new Response(`window.RV_SUPABASE=${JSON.stringify(config)};${switchDashboard}`, {
    headers: {
      'Content-Type': 'text/javascript; charset=utf-8',
      'X-Robots-Tag': 'noindex'
    }
  })
}
