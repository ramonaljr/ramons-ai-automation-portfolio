import { inboxRetrySchema, ownerRpcFailure, parseJsonBody, type FailureText, type RpcError } from './always-on'
import { getMissionOwner, privateJson } from './owner'

// Server plumbing shared by the always-on owner routes: body reading with a size cap, RPC error
// mapping, and the inbox retry that two paths answer (the contract's `POST /inbox {action: "retry"}`
// and `POST /inbox/retry`). Route files may only export handlers, so this lives here.

/** Reads a JSON body of at most `maxBytes`, or returns the 413/400 response to send. */
export async function readOwnerBody(
  request: Request,
  maxBytes: number
): Promise<{ value: unknown; response?: undefined } | { value?: undefined; response: Response }> {
  if (Number(request.headers.get('content-length') ?? 0) > maxBytes) {
    return { response: privateJson({ error: 'The request is too large.' }, 413) }
  }

  let text: string

  try {
    text = await request.text()
  } catch {
    return { response: privateJson({ error: 'The request could not be read.' }, 400) }
  }

  const parsed = parseJsonBody(text, maxBytes)

  if (!parsed.ok) {
    return {
      response:
        parsed.status === 413
          ? privateJson({ error: 'The request is too large.' }, 413)
          : privateJson({ error: 'A JSON request is required.' }, 400)
    }
  }

  return { value: parsed.value }
}

export function ownerFailure(error: RpcError, text: FailureText) {
  const failure = ownerRpcFailure(error, text)

  return privateJson({ error: failure.error }, failure.status)
}

/** Owner retry of a failed inbox row: it goes back to pending and the worker routes it again. */
export async function retryInboxItem(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const body = await readOwnerBody(request, 1024)

  if (body.response) return body.response

  const parsed = inboxRetrySchema.safeParse(body.value)

  if (!parsed.success) return privateJson({ error: 'Choose an inbox item to retry.' }, 400)

  try {
    const { data, error } = await access.db.rpc('mc_inbox_retry', { p_id: parsed.data.id })

    if (error || !data) {
      return ownerFailure(error, {
        unavailable: 'The inbox is unavailable.',
        notFound: 'That inbox item was not found. Refresh and try again.',
        conflict: 'Only a failed item can be retried.'
      })
    }

    return privateJson(data)
  } catch {
    return privateJson({ error: 'The inbox is unavailable.' }, 503)
  }
}
