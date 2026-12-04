import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  return access.response ?? privateJson({ allowed: true })
}
