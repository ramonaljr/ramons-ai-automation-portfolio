import { EngineError, startRun } from '@/lib/mission-control/hermes-engine'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'
import {
  parseSuite,
  stepBlock,
  stepPrompt,
  suiteCommandSchema,
  toMinor,
  toStoredProject
} from '@/lib/mission-control/suite'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Digital Product Suite projects. Steps hand Hermes a draft-only brief built here from the stored
// project, so the page can't change what Hermes is told. When the tables aren't set up yet,
// `available` is false.

export async function GET(request: Request) {
  try {
    const ctx = await getMissionOwner(request)

    if (ctx.response) return ctx.response
    const { data, error } = await ctx.db.rpc('mc_suite_get')

    return privateJson({ projects: error ? [] : parseSuite(data), available: !error })
  } catch {
    return privateJson({ error: 'The Product Suite is unavailable.' }, 503)
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await getMissionOwner(request)

    if (ctx.response) return ctx.response
    const raw = await request.text()

    if (raw.length > 4096) return privateJson({ error: 'Request too large.' }, 413)
    let body: unknown

    try {
      body = JSON.parse(raw)
    } catch {
      return privateJson({ error: 'Invalid request.' }, 400)
    }

    const parsed = suiteCommandSchema.safeParse(body)

    if (!parsed.success) return privateJson({ error: 'Check the name, the product, the price and the spend cap.' }, 400)

    const command = parsed.data

    if (command.action === 'save') {
      const { data, error } = await ctx.db.rpc('mc_suite_project_save', { p_project: toStoredProject(command.project) })

      if (error?.code === 'P0001') return privateJson({ error: 'You can keep up to 50 projects.' }, 409)
      if (error?.code === '22023' || error?.code === '23514')
        return privateJson({ error: 'Check the fields and try again.' }, 400)
      if (error?.code === 'P0002') return privateJson({ error: 'That project was not found.' }, 404)
      if (error) return privateJson({ error: 'The Product Suite is not set up yet, or it could not be saved.' }, 503)

      return privateJson({ saved: data }, command.project.id ? 200 : 201)
    }

    if (command.action === 'delete') {
      const { error } = await ctx.db.rpc('mc_suite_project_delete', { p_id: command.id })

      if (error?.code === 'P0002') return privateJson({ error: 'That project was not found.' }, 404)
      if (error) return privateJson({ error: 'Could not remove the project.' }, 503)

      return privateJson({ deleted: true })
    }

    if (command.action === 'spend') {
      const { data, error } = await ctx.db.rpc('mc_suite_spend_add', {
        p_project: command.projectId,
        p_amount: toMinor(command.amount),
        p_note: command.note || null
      })

      if (error?.code === 'P0001')
        return privateJson({ error: 'That would go over the spend cap. Raise the cap first if you mean to.' }, 409)
      if (error?.code === 'P0002') return privateJson({ error: 'That project was not found.' }, 404)
      if (error?.code === '22023' || error?.code === '23514')
        return privateJson({ error: 'Check the amount and try again.' }, 400)
      if (error) return privateJson({ error: 'Could not log the spend.' }, 503)

      return privateJson({ spend: data }, 201)
    }

    if (command.action === 'spend_update') {
      const { data, error } = await ctx.db.rpc('mc_suite_spend_update', {
        p_id: command.id,
        p_amount_minor: command.amountMinor,
        p_note: command.note ?? null,
        p_spent_on: command.spentOn ?? null
      })

      if (error?.code === 'P0001')
        return privateJson({ error: 'That would go over the spend cap. Raise the cap first if you mean to.' }, 409)
      if (error?.code === 'P0002') return privateJson({ error: 'That spend entry was not found.' }, 404)
      if (error?.code === '22023' || error?.code === '23514')
        return privateJson({ error: 'Check the amount and try again.' }, 400)
      if (error) return privateJson({ error: 'Could not update the spend.' }, 503)

      return privateJson({ spend: data })
    }

    if (command.action === 'spend_delete') {
      const { data, error } = await ctx.db.rpc('mc_suite_spend_delete', { p_id: command.id })

      if (error?.code === 'P0002') return privateJson({ error: 'That spend entry was not found.' }, 404)
      if (error) return privateJson({ error: 'Could not remove the spend.' }, 503)

      return privateJson(data ?? { deleted: true })
    }

    const { data, error } = await ctx.db.rpc('mc_suite_get')

    if (error) return privateJson({ error: 'The Product Suite is not set up yet.' }, 503)
    const project = parseSuite(data).find(item => item.id === command.projectId)

    if (!project) return privateJson({ error: 'That project was not found.' }, 404)
    const blocked = stepBlock(project)

    if (blocked) return privateJson({ error: blocked }, 409)

    try {
      return privateJson({ run: await startRun(ctx.db, stepPrompt(project, command.step)) }, 201)
    } catch (err) {
      if (err instanceof EngineError) return privateJson({ error: err.message }, err.status)

      return privateJson({ error: 'Hermes is unavailable.' }, 503)
    }
  } catch {
    return privateJson({ error: 'The Product Suite is unavailable.' }, 503)
  }
}
