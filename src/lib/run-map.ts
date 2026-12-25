/**
 * Where each box sits on the demo's map, and the lines between them.
 *
 * Across is a percentage of the map's width and down is pixels, because the
 * lines are stretched sideways to fit. The stylesheet reads the same numbers.
 */
import type { HandOff } from './agent-run'

const COLUMNS = 4

export const ROW_HEIGHT = 128
export const ROW_GAP = 72
export const COL_GAP = 5
export const COL_WIDTH = (100 - (COLUMNS - 1) * COL_GAP) / COLUMNS

/** The first four run left to right, the next four right to left below, so the story reads as one loop. */
export function placeAt(index: number) {
  const row = Math.floor(index / COLUMNS)
  const col = row === 0 ? index : COLUMNS * 2 - 1 - index

  return { col: col + 1, row: row + 1 }
}

export function mapHeight(count: number) {
  const rows = Math.ceil(count / COLUMNS)

  return rows * ROW_HEIGHT + (rows - 1) * ROW_GAP
}

type Spot = ReturnType<typeof placeAt>

const num = (value: number) => Number(value.toFixed(3))
const left = ({ col }: Spot) => (col - 1) * (COL_WIDTH + COL_GAP)
const top = ({ row }: Spot) => (row - 1) * (ROW_HEIGHT + ROW_GAP)
const middle = (spot: Spot) => left(spot) + COL_WIDTH / 2

/** A straight line between neighbours, otherwise a curve through the gap between the rows. */
function path(a: Spot, b: Spot) {
  const [first, second] = a.row < b.row || (a.row === b.row && a.col < b.col) ? [a, b] : [b, a]
  const across = second.col - first.col

  if (first.row === second.row && across === 1) {
    return `M${num(left(first) + COL_WIDTH)} ${top(first) + ROW_HEIGHT / 2}H${num(left(second))}`
  }

  if (first.row !== second.row && across === 0) {
    return `M${num(middle(first))} ${top(first) + ROW_HEIGHT}V${top(second)}`
  }

  // Each curve leaves a card at its own point, so no two start on top of each other or on a straight line.
  const sameRow = first.row === second.row
  const shift = across * 3 - (sameRow ? Math.sign(across) * 1.5 : 0)
  const x1 = num(middle(first) + shift)
  const x2 = num(middle(second) - shift)

  // The gap runs from the bottom of the top row to the top of the bottom row.
  const gapTop = ROW_HEIGHT

  if (!sameRow) {
    const half = gapTop + ROW_GAP / 2

    return `M${x1} ${gapTop}C${x1} ${half} ${x2} ${half} ${x2} ${gapTop + ROW_GAP}`
  }

  // A longer jump dips further. It stays short of halfway, clear of the other row's curves.
  const start = first.row === 1 ? gapTop : gapTop + ROW_GAP
  const dip = num(start + (first.row === 1 ? 1 : -1) * (8 + across * 12))

  return `M${x1} ${start}C${x1} ${dip} ${x2} ${dip} ${x2} ${start}`
}

/** One line for each pair of boxes that hand something over, whichever way it goes. */
export function mapLines(ids: string[], steps: Pick<HandOff, 'from' | 'to'>[]) {
  const pairs = new Map(steps.map(({ from, to }) => [[from, to].sort().join(), [from, to] as const]))

  return [...pairs.values()].map(ends => ({
    ends,
    d: path(placeAt(ids.indexOf(ends[0])), placeAt(ids.indexOf(ends[1])))
  }))
}
