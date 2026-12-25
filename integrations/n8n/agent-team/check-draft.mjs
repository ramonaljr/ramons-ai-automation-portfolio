const key = text => String(text ?? '').trim().toLowerCase()
const cents = amount => Math.round(Number(amount) * 100)
const money = amount => `$${Number(amount).toLocaleString('en-US')}`

/**
 * Checks a drafted quote against the price list. Plain arithmetic, no AI: a
 * price is right or it is not. Returns one line per check, for the hand-off.
 */
export function checkDraft(draft, priceList) {
  const listed = new Map(priceList.map(row => [key(row.item), row]))
  const items = Array.isArray(draft?.items) ? draft.items : []

  const unknown = items.filter(line => !listed.has(key(line.item)))
  const known = items.filter(line => listed.has(key(line.item)))
  const stopped = known.filter(line => key(listed.get(key(line.item)).available) === 'false')
  const wrong = known.filter(line => cents(line.unitPrice) !== cents(listed.get(key(line.item)).unitPrice))

  const sum = items.reduce((total, line) => total + cents(line.unitPrice) * Number(line.qty), 0)
  const allowed = new Set([sum, ...items.flatMap(l => [cents(l.unitPrice), cents(l.unitPrice) * Number(l.qty)])])
  const quoted = [...String(draft?.body ?? '').matchAll(/\$\s?([\d,]+(?:\.\d{1,2})?)/g)].map(m => m[1].replace(/,/g, ''))
  const stray = quoted.filter(amount => !allowed.has(cents(amount)))

  const badQty = items.filter(line => !Number.isInteger(Number(line.qty)) || Number(line.qty) < 1)
  const addsUp = cents(draft?.total) === sum

  const names = lines => lines.map(line => line.item).join(', ')

  return [
    { label: 'Every item is on the price list', ok: items.length > 0 && !unknown.length, note: names(unknown) },
    { label: 'Every item is still sold', ok: !stopped.length, note: names(stopped) },
    {
      label: 'Prices match the list',
      ok: !wrong.length,
      note: wrong.map(l => `${l.item}: ${money(l.unitPrice)}, list says ${money(listed.get(key(l.item)).unitPrice)}`).join('; ')
    },
    {
      label: 'The total adds up',
      ok: items.length > 0 && !badQty.length && addsUp,
      note: [
        ...badQty.map(l => `${l.item}: quantity ${l.qty} is not a whole number of 1 or more`),
        addsUp ? '' : `Draft says ${money(draft?.total)}, items add up to ${money(sum / 100)}`
      ]
        .filter(Boolean)
        .join('; ')
    },
    {
      label: 'No other amounts in the message',
      ok: !stray.length,
      note: stray.map(money).join(', ')
    }
  ]
}
