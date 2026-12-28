import { privateJson } from './owner'

// Shared by the agent onboarding routes: a size-bounded JSON body and a mapping from the database's
// refusals to plain-language responses. The messages come from the migrations and name no secret.
export async function readBoundedJson(
  request: Request,
  maxBytes: number
): Promise<{ body: unknown } | { response: Response }> {
  if (Number(request.headers.get('content-length')) > maxBytes) {
    return { response: privateJson({ error: 'Request too large.' }, 413) }
  }

  const input = await request.text()

  if (Buffer.byteLength(input, 'utf8') > maxBytes)
    return { response: privateJson({ error: 'Request too large.' }, 413) }

  try {
    return { body: JSON.parse(input) }
  } catch {
    return { response: privateJson({ error: 'A JSON command is required.' }, 400) }
  }
}

export function agentRpcFailure(error: { code?: string; message?: string }, fallback: string) {
  if (error.code === 'P0002') return privateJson({ error: 'Agent was not found.' }, 404)

  // MC409: a refusal with a plain-language reason (illegal move, no passing check, stale edit).
  if (error.code === 'MC409') return privateJson({ error: error.message ?? fallback }, 409)

  // 22023: the database rejected a field; return a static safe message.
  if (error.code === '22023') return privateJson({ error: 'One or more fields are invalid.' }, 400)
  if (error.code === '42501') return privateJson({ error: 'Sign in to Mission Control.' }, 401)

  return privateJson({ error: fallback }, 503)
}
