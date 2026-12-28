import { z } from 'zod'

import { getMissionOwner, privateJson as reply } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const retrySchema = z
  .object({
    missionId: z.uuid(),
    assignmentId: z.uuid(),
    expectedVersion: z.number().int().positive().max(2147483647),
    reason: z.string().trim().min(1).max(3000)
  })
  .strict()

export async function POST(request: Request) {
  try {
    const context = await getMissionOwner(request)

    if (context.response) return context.response

    if (Number(request.headers.get('content-length')) > 16_384) {
      return reply({ error: 'Retry request is too large.' }, 413)
    }

    let body: unknown

    try {
      const input = await request.text()

      if (Buffer.byteLength(input, 'utf8') > 16_384) return reply({ error: 'Retry request is too large.' }, 413)
      body = JSON.parse(input)
    } catch {
      return reply({ error: 'A JSON retry request is required.' }, 400)
    }

    const command = retrySchema.safeParse(body)

    if (!command.success) return reply({ error: 'Supply the mission, step, version and a reason.' }, 400)

    const { data, error } = await context.db.rpc('mc_assignment_retry_blocked', { p_command: command.data })

    if (error?.code === 'P0002') return reply({ error: 'Mission or step was not found.' }, 404)
    if (error?.code === 'MC409') return reply({ error: 'Only a blocked agent step can be retried.' }, 409)
    if (error?.code === '22023') return reply({ error: 'That retry request is invalid.' }, 400)

    return error || !data ? reply({ error: 'Mission storage is unavailable.' }, 503) : reply(data)
  } catch {
    return reply({ error: 'Mission storage is unavailable.' }, 503)
  }
}
