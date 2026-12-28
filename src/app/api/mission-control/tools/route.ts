import { z } from 'zod'

import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'
import { findTool, parseSwitches, toolEntries } from '@/lib/mission-control/tool-registry'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// The tools registry with each tool's on or off switch. When the switch table isn't set up yet, every
// tool reads as on and `switchesAvailable` is false, so the page still works.

const switchSchema = z.object({ tool: z.string().min(2).max(60), enabled: z.boolean() }).strict()

export async function GET(request: Request) {
  try {
    const ctx = await getMissionOwner(request)

    if (ctx.response) return ctx.response
    const { data, error } = await ctx.db.rpc('mc_tool_switches_get')

    return privateJson({ tools: toolEntries(error ? {} : parseSwitches(data)), switchesAvailable: !error })
  } catch {
    return privateJson({ error: 'Tools are unavailable.' }, 503)
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await getMissionOwner(request)

    if (ctx.response) return ctx.response

    if (Number(request.headers.get('content-length')) > 512) {
      return privateJson({ error: 'Request too large.' }, 413)
    }

    const raw = await request.text()

    if (Buffer.byteLength(raw, 'utf8') > 512) return privateJson({ error: 'Request too large.' }, 413)
    let body: unknown

    try {
      body = JSON.parse(raw)
    } catch {
      return privateJson({ error: 'Invalid request.' }, 400)
    }

    const parsed = switchSchema.safeParse(body)

    if (!parsed.success || !findTool(parsed.data.tool)) return privateJson({ error: 'Unknown tool.' }, 400)

    const { data, error } = await ctx.db.rpc('mc_tool_switch_set', {
      p_tool: parsed.data.tool,
      p_enabled: parsed.data.enabled
    })

    if (error) {
      return privateJson({ error: 'Tool switches are not set up yet. Apply the tools migration first.' }, 503)
    }

    return privateJson({ tools: toolEntries(parseSwitches(data)), switchesAvailable: true })
  } catch {
    return privateJson({ error: 'Tools are unavailable.' }, 503)
  }
}
