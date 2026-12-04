import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const ctx = await getMissionOwner(request)

  if (ctx.response) return ctx.response
  const { data, error } = await ctx.db.rpc('mc_performance')

  return error ? privateJson({ error: 'Operating metrics are unavailable.' }, 503) : privateJson(data)
}
