import type { CityDistrict, CityState } from './bot-city'

/**
 * The Bot City office: a floor plan for the 3D view. Every department gets a room with one desk per
 * agent and a lounge along its front wall. A shared hall in front of the rooms holds your desk, where
 * agents line up when a step waits on you, the help desk, where stuck agents wait, and the Hermes
 * engine. Where an agent stands follows its real state from buildCity. Everything here is pure so the
 * same data always draws the same office, and the scene only has to animate between the targets.
 */

export type OfficePose = 'sit' | 'lounge' | 'stand'

export type OfficePoint = { x: number; z: number }

export type OfficeDesk = OfficePoint & { slug: string }

export type OfficeRoom = {
  id: string
  name: string
  x: number
  z: number
  w: number
  d: number

  /** 0 is the row next to the hall; higher rows sit further back. */
  row: number
  desks: OfficeDesk[]
  lounge: OfficePoint[]
}

export type OfficePlacement = {
  slug: string
  roomId: string
  roomIndex: number
  state: CityState
  pose: OfficePose
  x: number
  z: number

  /** Rotation around the vertical axis once arrived, in radians. 0 faces the back wall (negative z). */
  facing: number
}

export type OfficeLayout = {
  width: number
  depth: number
  rooms: OfficeRoom[]
  hall: { x: number; z: number; w: number; d: number }
  review: OfficePoint
  help: OfficePoint
  engine: OfficePoint

  /** The middle of the whole floor, where the camera looks by default. */
  center: OfficePoint

  /** Walkways between room columns, as x positions, that lead from the back rows to the hall. */
  aisles: number[]
  placements: OfficePlacement[]
}

/** One color per state, shared by the 3D scene and the page around it. */
export const stateColors: Record<CityState, string> = {
  needs_you: '#fbbf24',
  blocked: '#f87171',
  working: '#4ade80',
  queued: '#60a5fa',
  waiting_engine: '#f59e0b',
  idle: '#94a3b8',
  paused: '#64748b'
}

export const DESK_SPACING = 2.6
const DESK_ROWS = 2
const ROOM_D = 7.5
const GAP = 1.2
const HALL_D = 6

/** A seat sits this far in front of its desk, toward the room's front wall. */
export const SEAT_OFFSET = 0.85

function roomWidth(agentCount: number) {
  const perRow = Math.max(3, Math.ceil(agentCount / DESK_ROWS))

  return perRow * DESK_SPACING + 2
}

const poseFor: Record<CityState, OfficePose> = {
  working: 'sit',
  queued: 'sit',
  waiting_engine: 'sit',
  paused: 'sit',
  idle: 'lounge',
  needs_you: 'stand',
  blocked: 'stand'
}

/** Standing spots in a short row in front of a counter, spread so agents never overlap. */
export function lineSpot(counter: OfficePoint, index: number): OfficePoint {
  const perRow = 5
  const row = Math.floor(index / perRow)
  const col = index % perRow
  const side = col === 0 ? 0 : col % 2 === 1 ? Math.ceil(col / 2) : -Math.ceil(col / 2)

  return { x: round(counter.x + side * 1.05), z: round(counter.z + 1.5 + row * 1.1) }
}

function round(value: number) {
  return Math.round(value * 1000) / 1000
}

export function officeLayout(districts: CityDistrict[]): OfficeLayout {
  const count = districts.length
  const cols = Math.max(1, Math.min(3, count))
  const rows = Math.max(1, Math.ceil(count / cols))
  const largest = Math.max(1, ...districts.map(d => d.agents.length))
  const w = roomWidth(largest)
  const width = cols * w + (cols - 1) * GAP
  const roomsDepth = rows * ROOM_D + (rows - 1) * GAP

  const rooms: OfficeRoom[] = districts.map((district, index) => {
    const col = index % cols
    const row = Math.floor(index / cols)

    // Center the last row when it is short, so the floor stays balanced.
    const inRow = row === rows - 1 ? count - row * cols : cols
    const rowOffset = ((cols - inRow) * (w + GAP)) / 2
    const x = round(-width / 2 + rowOffset + col * (w + GAP) + w / 2)
    const z = round(-(row * (ROOM_D + GAP)) - ROOM_D / 2 - GAP / 2)
    const perRow = Math.max(3, Math.ceil(district.agents.length / DESK_ROWS))

    const desks = district.agents.map((agent, i) => {
      const deskRow = Math.floor(i / perRow)
      const deskCol = i % perRow

      return {
        slug: agent.slug,
        x: round(x + (deskCol - (perRow - 1) / 2) * DESK_SPACING),
        z: round(z - ROOM_D / 2 + 1.6 + deskRow * 2.6)
      }
    })

    const lounge = district.agents.map((_, i) => ({
      x: round(x + (i - (district.agents.length - 1) / 2) * 1.1),
      z: round(z + ROOM_D / 2 - 1.1)
    }))

    return { id: district.id, name: district.name, x, z, w, d: ROOM_D, row, desks, lounge }
  })

  const hall = { x: 0, z: round(GAP / 2 + HALL_D / 2), w: Math.max(width, 3 * w), d: HALL_D }
  const review = { x: 0, z: round(hall.z - 1.4) }
  const help = { x: round(Math.min(hall.w / 2 - 3, 7)), z: review.z }
  const engine = { x: round(-Math.min(hall.w / 2 - 3, 7)), z: review.z }

  const aisles = [-width / 2 - GAP / 2, width / 2 + GAP / 2]

  for (let c = 1; c < cols; c++) aisles.push(round(-width / 2 + c * (w + GAP) - GAP / 2))
  aisles.sort((a, b) => a - b)

  const top = -(roomsDepth + GAP / 2)
  const bottom = hall.z + hall.d / 2
  const center = { x: 0, z: round((top + bottom) / 2) }

  const placements: OfficePlacement[] = []
  let atReview = 0
  let atHelp = 0

  districts.forEach((district, roomIndex) => {
    const room = rooms[roomIndex]

    district.agents.forEach((agent, i) => {
      const pose = poseFor[agent.state]
      const desk = room.desks[i]
      let spot: OfficePoint
      const facing = 0

      if (pose === 'sit') {
        spot = { x: desk.x, z: round(desk.z + SEAT_OFFSET) }
      } else if (pose === 'lounge') {
        spot = room.lounge[i]
      } else if (agent.state === 'needs_you') {
        spot = lineSpot(review, atReview++)
      } else {
        spot = lineSpot(help, atHelp++)
      }

      placements.push({
        slug: agent.slug,
        roomId: room.id,
        roomIndex,
        state: agent.state,
        pose,
        x: spot.x,
        z: spot.z,
        facing
      })
    })
  })

  return {
    width: Math.max(width, hall.w),
    depth: roomsDepth + GAP + HALL_D,
    rooms,
    hall,
    review,
    help,
    engine,
    center,
    aisles: aisles.map(round),
    placements
  }
}

function inside(room: OfficeRoom, p: OfficePoint) {
  return Math.abs(p.x - room.x) <= room.w / 2 + 0.01 && Math.abs(p.z - room.z) <= room.d / 2 + 0.01
}

/** The walk from a room out to the hall: through the open front, along the corridor and down an aisle. */
function roomToHall(layout: OfficeLayout, room: OfficeRoom): OfficePoint[] {
  const front = round(room.z + room.d / 2)
  const door = { x: room.x, z: round(front - 0.4) }

  if (room.row === 0) return [door, { x: room.x, z: round(front + GAP) }]

  const corridor = round(front + GAP / 2)
  const aisle = layout.aisles.reduce((best, x) => (Math.abs(x - room.x) < Math.abs(best - room.x) ? x : best))

  return [door, { x: room.x, z: corridor }, { x: aisle, z: corridor }, { x: aisle, z: round(GAP) }]
}

/**
 * Waypoints for an agent walking from one spot to another, ending at the target. Agents stay in
 * their own room or the hall, so a walk is either inside one of those or between the two.
 */
export function officeRoute(layout: OfficeLayout, roomIndex: number, from: OfficePoint, to: OfficePoint): OfficePoint[] {
  const room = layout.rooms[roomIndex]

  if (!room) return [to]
  const fromIn = inside(room, from)
  const toIn = inside(room, to)

  if (fromIn === toIn) return [to]
  const out = roomToHall(layout, room)

  return fromIn ? [...out, to] : [...out.reverse(), to]
}

/** Counts for the legend: how many agents are in each part of the office. */
export function officeCounts(layout: OfficeLayout) {
  const counts = { atDesk: 0, lounge: 0, yourDesk: 0, helpDesk: 0 }

  for (const p of layout.placements) {
    if (p.pose === 'sit') counts.atDesk++
    else if (p.pose === 'lounge') counts.lounge++
    else if (p.state === 'needs_you') counts.yourDesk++
    else counts.helpDesk++
  }

  return counts
}
