import type { CityDistrict, CityState } from './bot-city'

/**
 * The Bot City office: a floor plan for the 3D view, in the style of an isometric open-plan office.
 * Desks sit in rows at the back, grouped by department, each with its agent's chair and screen. A
 * walkway runs in front of them, and along the front are the lounge, the meeting table where agents
 * gather when a step waits on you, and the help desk where stuck agents line up. The Hermes server
 * rack and a coffee corner sit at the sides. Where an agent stands follows its real state from
 * buildCity. Everything here is pure, so the same data always draws the same office, and the scene
 * only has to animate between targets.
 */

export type OfficeZone = 'desk' | 'lounge' | 'review' | 'help'

export type OfficePose = 'sit' | 'stand'

export type OfficePoint = { x: number; z: number }

export type OfficeDesk = OfficePoint & { slug: string; roomIndex: number; row: number }

export type OfficeDecorKind =
  | 'bookcase'
  | 'plant'
  | 'plantSmall'
  | 'lamp'
  | 'sofa'
  | 'loungeChair'
  | 'coffeeTable'
  | 'meetingTable'
  | 'meetingChair'
  | 'helpDesk'
  | 'cabinet'
  | 'coffeeMachine'
  | 'fridge'
  | 'rug'

/** One piece of furniture or decor. rotation is the way its front faces, in the same convention as an agent's facing. */
export type OfficeDecor = OfficePoint & { kind: OfficeDecorKind; rotation: number; w?: number; d?: number }

export type OfficeTeam = { id: string; name: string; roomIndex: number; x: number; z: number; w: number }

export type OfficePlacement = {
  slug: string
  roomIndex: number
  state: CityState
  zone: OfficeZone
  pose: OfficePose
  x: number
  z: number

  /** Rotation around the vertical axis once arrived, in radians. 0 faces the back wall (negative z). */
  facing: number
}

export type OfficeLayout = {
  width: number
  depth: number
  desks: OfficeDesk[]
  teams: OfficeTeam[]
  decor: OfficeDecor[]

  /** The z of the walkway in front of the desks, and the x of the aisles at each side of them. */
  walkway: number
  aisles: [number, number]
  review: OfficePoint
  help: OfficePoint
  lounge: OfficePoint
  engine: OfficePoint
  center: OfficePoint
  placements: OfficePlacement[]
}

/** One color per state, shared by the 3D scene and the page around it. */
export const stateColors: Record<CityState, string> = {
  needs_you: '#f59e0b',
  blocked: '#ef4444',
  working: '#22c55e',
  queued: '#3b82f6',
  waiting_engine: '#f97316',
  idle: '#94a3b8',
  paused: '#64748b'
}

export const DESK_SPACING = 2.1
export const ROW_SPACING = 2.7

/** A chair sits this far in front of its desk, toward the walkway. */
export const SEAT_OFFSET = 0.75

const BACK_MARGIN = 1.4
const FRONT_DEPTH = 5.6

const zoneFor: Record<CityState, OfficeZone> = {
  working: 'desk',
  queued: 'desk',
  waiting_engine: 'desk',
  paused: 'desk',
  idle: 'lounge',
  needs_you: 'review',
  blocked: 'help'
}

function round(value: number) {
  return Math.round(value * 1000) / 1000
}

/** The turn that faces from one point toward another, in the scene's convention. */
export function faceToward(from: OfficePoint, to: OfficePoint) {
  return round(Math.atan2(-(to.x - from.x), -(to.z - from.z)))
}

/** Standing spots in short rows in front of a counter, spread so agents never overlap. */
export function lineSpot(counter: OfficePoint, index: number): OfficePoint {
  const perRow = 4
  const row = Math.floor(index / perRow)
  const col = index % perRow
  const side = col === 0 ? 0 : col % 2 === 1 ? Math.ceil(col / 2) : -Math.ceil(col / 2)

  return { x: round(counter.x + side * 0.85 + (row % 2) * 0.42), z: round(counter.z + 1.3 + row * 0.85) }
}

/** Spots around the meeting table: a ring first, then a wider ring behind it. */
function tableSpot(table: OfficePoint, index: number): OfficePoint {
  const ring = index < 8 ? 0 : 1
  const slot = ring === 0 ? index : index - 8
  const count = ring === 0 ? 8 : 12
  const radius = ring === 0 ? 1.8 : 2.55
  const angle = (slot / count) * Math.PI * 2 + Math.PI / 8

  return { x: round(table.x + Math.sin(angle) * radius), z: round(table.z + Math.cos(angle) * radius) }
}

export function officeLayout(districts: CityDistrict[]): OfficeLayout {
  const agents = districts.flatMap((district, roomIndex) => district.agents.map(agent => ({ agent, roomIndex })))
  const count = agents.length
  const perRow = count <= 8 ? 4 : count <= 15 ? 5 : 6
  const rows = Math.max(1, Math.ceil(count / perRow))
  const blockW = perRow * DESK_SPACING
  const width = round(Math.max(15, blockW + 7))
  const depth = round(BACK_MARGIN + rows * ROW_SPACING + 1 + FRONT_DEPTH)
  const back = -depth / 2

  // Desks fill row by row, so a department's agents sit next to each other.
  const desks: OfficeDesk[] = agents.map(({ agent, roomIndex }, i) => {
    const row = Math.floor(i / perRow)
    const col = i % perRow
    const inRow = Math.min(perRow, count - row * perRow)

    return {
      slug: agent.slug,
      roomIndex,
      row,
      x: round((col - (inRow - 1) / 2) * DESK_SPACING),
      z: round(back + BACK_MARGIN + 0.4 + row * ROW_SPACING)
    }
  })

  const walkway = round(back + BACK_MARGIN + rows * ROW_SPACING + 0.4)
  const aisles: [number, number] = [round(-blockW / 2 - 0.9), round(blockW / 2 + 0.9)]
  const zoneZ = round(walkway + 2.7)
  const review = { x: 0, z: zoneZ }
  const lounge = { x: round(-width / 2 + 3.1), z: zoneZ }
  const help = { x: round(width / 2 - 3.1), z: round(zoneZ - 0.6) }
  const engine = { x: round(width / 2 - 1), z: round(back + 1.2) }

  // A thin colored strip on the floor behind each department's run of desks in a row.
  const teams: OfficeTeam[] = []

  districts.forEach((district, roomIndex) => {
    const mine = desks.filter(d => d.roomIndex === roomIndex)

    for (const row of new Set(mine.map(d => d.row))) {
      const inRow = mine.filter(d => d.row === row)
      const xs = inRow.map(d => d.x)

      teams.push({
        id: `${district.id}-${row}`,
        name: district.name,
        roomIndex,
        x: round((Math.min(...xs) + Math.max(...xs)) / 2),
        z: round(inRow[0].z - 0.7),
        w: round(Math.max(...xs) - Math.min(...xs) + 1.8)
      })
    }
  })

  const decor: OfficeDecor[] = []

  // Back wall: bookcases with plants between them, clear of the server rack.
  const shelves = Math.max(2, Math.floor((width - 4) / 3.2))

  for (let i = 0; i < shelves; i++) {
    const x = round(-width / 2 + 1.6 + (i * (width - 4.6)) / Math.max(1, shelves - 1))

    if (Math.abs(x - engine.x) < 1.8) continue
    decor.push({ kind: i % 2 === 0 ? 'bookcase' : 'plant', x, z: round(back + 0.45), rotation: Math.PI })
  }

  // Left wall: a plant in the corner and a floor lamp by the walkway.
  decor.push({ kind: 'plant', x: round(-width / 2 + 0.55), z: round(back + 0.55), rotation: 0 })
  decor.push({ kind: 'lamp', x: round(-width / 2 + 0.45), z: walkway, rotation: -Math.PI / 2 })

  // Lounge: a rug, a sofa facing a coffee table, and two lounge chairs.
  decor.push({ kind: 'rug', x: lounge.x, z: lounge.z, rotation: 0, w: 4.4, d: 3.6 })
  decor.push({ kind: 'coffeeTable', x: lounge.x, z: lounge.z, rotation: 0 })
  decor.push({ kind: 'sofa', x: lounge.x, z: round(lounge.z + 1.25), rotation: 0 })
  decor.push({ kind: 'loungeChair', x: round(lounge.x - 1.6), z: round(lounge.z - 0.3), rotation: -Math.PI / 2 })
  decor.push({ kind: 'loungeChair', x: round(lounge.x + 1.6), z: round(lounge.z - 0.3), rotation: Math.PI / 2 })
  decor.push({ kind: 'plantSmall', x: round(lounge.x - 2), z: round(lounge.z + 1.45), rotation: 0 })

  // Meeting table with chairs around it, facing in.
  decor.push({ kind: 'rug', x: review.x, z: review.z, rotation: 0, w: 4.8, d: 4.4 })
  decor.push({ kind: 'meetingTable', x: review.x, z: review.z, rotation: 0 })

  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2
    const spot = { x: round(review.x + Math.sin(angle) * 1.1), z: round(review.z + Math.cos(angle) * 1.1) }

    decor.push({ kind: 'meetingChair', ...spot, rotation: faceToward(spot, review) })
  }

  // Help desk, and a coffee corner along the right wall.
  decor.push({ kind: 'helpDesk', x: help.x, z: help.z, rotation: Math.PI })
  decor.push({ kind: 'plantSmall', x: round(help.x + 1.4), z: round(help.z - 0.3), rotation: 0 })
  decor.push({ kind: 'cabinet', x: round(width / 2 - 0.55), z: round(walkway - 1.5), rotation: Math.PI / 2 })
  decor.push({ kind: 'coffeeMachine', x: round(width / 2 - 0.55), z: round(walkway - 1.5), rotation: Math.PI / 2 })
  decor.push({ kind: 'fridge', x: round(width / 2 - 0.45), z: round(walkway - 0.1), rotation: Math.PI / 2 })

  const placements: OfficePlacement[] = []
  let atReview = 0
  let atHelp = 0
  let inLounge = 0

  // Seats on the sofa and the two lounge chairs, then standing room around the rug.
  const loungeSeats: (OfficePoint & { facing: number })[] = [
    { x: round(lounge.x - 0.45), z: round(lounge.z + 1.1), facing: 0 },
    { x: round(lounge.x + 0.45), z: round(lounge.z + 1.1), facing: 0 },
    { x: round(lounge.x - 1.5), z: round(lounge.z - 0.3), facing: -Math.PI / 2 },
    { x: round(lounge.x + 1.5), z: round(lounge.z - 0.3), facing: Math.PI / 2 }
  ]

  agents.forEach(({ agent, roomIndex }, i) => {
    const zone = zoneFor[agent.state]
    const desk = desks[i]
    let spot: OfficePoint
    let facing = 0
    let pose: OfficePose = 'stand'

    if (zone === 'desk') {
      spot = { x: desk.x, z: round(desk.z + SEAT_OFFSET) }
      pose = 'sit'
    } else if (zone === 'lounge') {
      const seat = loungeSeats[inLounge]

      if (seat) {
        spot = { x: seat.x, z: seat.z }
        facing = seat.facing
        pose = 'sit'
      } else {
        // Everyone else stands chatting in front of the coffee table, in rows of five.
        const k = inLounge - loungeSeats.length
        const row = Math.floor(k / 5)

        spot = { x: round(lounge.x + ((k % 5) - 2) * 0.8 + (row % 2) * 0.4), z: round(lounge.z - 1.7 - row * 0.8) }
        facing = faceToward(spot, lounge)
      }

      inLounge++
    } else if (zone === 'review') {
      spot = tableSpot(review, atReview++)
      facing = faceToward(spot, review)
    } else {
      spot = lineSpot(help, atHelp++)
      facing = faceToward(spot, help)
    }

    placements.push({ slug: agent.slug, roomIndex, state: agent.state, zone, pose, x: spot.x, z: spot.z, facing })
  })

  return {
    width,
    depth,
    desks,
    teams,
    decor,
    walkway,
    aisles,
    review,
    help,
    lounge,
    engine,
    center: { x: 0, z: 0 },
    placements
  }
}

/** Counts for the status bar: how many agents are in each part of the office. */
export function officeCounts(layout: OfficeLayout) {
  const counts = { atDesk: 0, lounge: 0, yourDesk: 0, helpDesk: 0 }

  for (const p of layout.placements) {
    if (p.zone === 'desk') counts.atDesk++
    else if (p.zone === 'lounge') counts.lounge++
    else if (p.zone === 'review') counts.yourDesk++
    else counts.helpDesk++
  }

  return counts
}

function inDeskBlock(layout: OfficeLayout, p: OfficePoint) {
  return p.z < layout.walkway - 0.05 && p.x > layout.aisles[0] && p.x < layout.aisles[1]
}

/** The walk from a seat out to the walkway: back from the chair, along the row's aisle, down a side aisle. */
function deskToWalkway(layout: OfficeLayout, from: OfficePoint): OfficePoint[] {
  const behind = round(from.z + 0.6)
  const lastRow = Math.max(...layout.desks.map(d => d.z))

  // The front row opens straight onto the walkway.
  if (from.z - SEAT_OFFSET >= lastRow - 0.01) return [{ x: from.x, z: layout.walkway }]

  const side =
    Math.abs(from.x - layout.aisles[0]) < Math.abs(from.x - layout.aisles[1]) ? layout.aisles[0] : layout.aisles[1]

  return [
    { x: from.x, z: behind },
    { x: side, z: behind },
    { x: side, z: layout.walkway }
  ]
}

/**
 * Waypoints for an agent walking from one spot to another, ending at the target. Agents leave the
 * desk rows by the aisle behind their chair and the side aisles, so they never walk through desks.
 */
export function officeRoute(layout: OfficeLayout, from: OfficePoint, to: OfficePoint): OfficePoint[] {
  const end = { x: to.x, z: to.z }
  const fromDesk = inDeskBlock(layout, from)
  const toDesk = inDeskBlock(layout, to)

  if (!fromDesk && !toDesk) return [end]

  if (fromDesk && toDesk) {
    if (Math.abs(from.z - to.z) < 0.05) return [end]

    return [...deskToWalkway(layout, from), ...deskToWalkway(layout, to).reverse(), end]
  }

  if (fromDesk) return [...deskToWalkway(layout, from), end]

  const inward = deskToWalkway(layout, to).reverse()

  return [{ x: inward[0].x, z: layout.walkway }, ...inward, end]
}
