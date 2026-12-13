import { retryInboxItem } from '@/lib/mission-control/always-on-routes'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Owner only: a failed inbox row goes back to pending, so the worker routes it again on its next cycle.
// Takes `{id}` (or the contract's `{action: "retry", id}`, also accepted by POST /api/mission-control/inbox).
export async function POST(request: Request) {
  return retryInboxItem(request)
}
