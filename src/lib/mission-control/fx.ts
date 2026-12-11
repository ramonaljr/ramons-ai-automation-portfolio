// Today's US dollar to peso rate, from the European Central Bank reference rates (api.frankfurter.dev, no key).
// Kept for six hours per server instance. Nothing about the owner is sent.

let cached: { rate: number; day: string; at: number } | null = null
const KEEP_MS = 6 * 60 * 60 * 1000

export function readUsdPhp(body: unknown): { rate: number; day: string } | null {
  if (!body || typeof body !== 'object') return null
  const record = body as { rates?: { PHP?: unknown }; date?: unknown }
  const rate = Number(record.rates?.PHP)

  if (!Number.isFinite(rate) || rate < 20 || rate > 200) return null

  return { rate: Math.round(rate * 100) / 100, day: typeof record.date === 'string' ? record.date.slice(0, 10) : '' }
}

export async function liveUsdPhp(now = Date.now()): Promise<{ rate: number; day: string } | null> {
  if (cached && now - cached.at < KEEP_MS) return { rate: cached.rate, day: cached.day }

  try {
    const response = await fetch('https://api.frankfurter.dev/v1/latest?from=USD&to=PHP', {
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(4000)
    })

    if (!response.ok) return cached ? { rate: cached.rate, day: cached.day } : null
    const reading = readUsdPhp(await response.json())

    if (!reading) return cached ? { rate: cached.rate, day: cached.day } : null
    cached = { ...reading, at: now }

    return reading
  } catch {
    return cached ? { rate: cached.rate, day: cached.day } : null
  }
}
