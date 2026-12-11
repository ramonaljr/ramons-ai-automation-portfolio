'use client'

/**
 * The 3D office for Bot City. Every department is a room with a desk per agent and a lounge, and a
 * shared hall holds your desk, the help desk and the Hermes engine. Agents are small characters who
 * walk between those spots as their real state changes: desk while they work, lounge when free, your
 * desk when a step waits on you, help desk when stuck. All positions come from officeLayout(); this
 * file only draws them and animates the walks. No textures, fonts or models are fetched, so the
 * dashboard's content security policy needs no change.
 */

import { useEffect, useMemo, useRef } from 'react'

import * as THREE from 'three'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { Html, OrbitControls } from '@react-three/drei'

import type { CityAgent, CityState } from '@/lib/mission-control/bot-city'
import {
  SEAT_OFFSET,
  officeRoute,
  stateColors,
  type OfficeLayout,
  type OfficePlacement,
  type OfficePoint,
  type OfficeRoom
} from '@/lib/mission-control/bot-office'

export const roomColors = ['#7c9cff', '#2dd4bf', '#f472b6', '#facc15', '#a78bfa', '#fb923c', '#34d399', '#38bdf8']

const screenColors: Record<CityState, string | null> = {
  working: '#5eead4',
  queued: '#60a5fa',
  waiting_engine: '#f59e0b',
  needs_you: '#fbbf24',
  blocked: '#f87171',
  idle: null,
  paused: null
}

const WALK_SPEED = 2.4
const WALL_H = 0.9

type Positions = Map<string, THREE.Vector3>

function shortText(text: string, max = 46) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function turnToward(current: number, target: number, amount: number) {
  let diff = target - current

  while (diff > Math.PI) diff -= Math.PI * 2
  while (diff < -Math.PI) diff += Math.PI * 2

  return current + diff * Math.min(1, amount)
}

/* ------------------------------------------------------------------ Furniture */

function Desk({ x, z, state }: { x: number; z: number; state: CityState | null }) {
  const screen = state ? screenColors[state] : null
  const lines = useRef<THREE.Group>(null)
  const widths = useMemo(() => [0.62, 0.38, 0.5, 0.28].map((w, i) => w * (0.7 + ((x * 7 + z * 3 + i) % 3) * 0.15)), [x, z])

  useFrame(({ clock }) => {
    if (!lines.current || state !== 'working') return
    const t = clock.elapsedTime

    lines.current.children.forEach((child, i) => {
      const mesh = child as THREE.Mesh
      const material = mesh.material as THREE.MeshBasicMaterial

      material.opacity = 0.35 + 0.65 * Math.max(0, Math.sin(t * 2.4 + i * 1.3 + x))
    })
  })

  return (
    <group position={[x, 0, z]}>
      {/* Desk top and legs */}
      <mesh position={[0, 0.74, 0]}>
        <boxGeometry args={[1.7, 0.07, 0.85]} />
        <meshStandardMaterial color='#2b3346' roughness={0.6} />
      </mesh>
      {[-0.78, 0.78].map(lx => (
        <mesh key={lx} position={[lx, 0.37, 0]}>
          <boxGeometry args={[0.06, 0.74, 0.75]} />
          <meshStandardMaterial color='#1c2232' />
        </mesh>
      ))}

      {/* Monitor */}
      <mesh position={[0, 0.82, -0.22]}>
        <boxGeometry args={[0.18, 0.08, 0.14]} />
        <meshStandardMaterial color='#151a26' />
      </mesh>
      <mesh position={[0, 1.18, -0.25]}>
        <boxGeometry args={[0.95, 0.58, 0.05]} />
        <meshStandardMaterial color='#0d1119' />
      </mesh>
      <mesh position={[0, 1.18, -0.222]}>
        <planeGeometry args={[0.86, 0.49]} />
        <meshStandardMaterial
          color={screen ?? '#0a0d14'}
          emissive={screen ?? '#000000'}
          emissiveIntensity={screen ? (state === 'working' ? 0.55 : 0.3) : 0}
          roughness={0.4}
        />
      </mesh>
      {state === 'working' && (
        <group ref={lines} position={[0, 1.18, -0.218]}>
          {widths.map((w, i) => (
            <mesh key={i} position={[-0.36 + w / 2, 0.15 - i * 0.1, 0]}>
              <planeGeometry args={[w, 0.035]} />
              <meshBasicMaterial color='#ecfeff' transparent opacity={0.8} />
            </mesh>
          ))}
        </group>
      )}

      {/* Keyboard */}
      <mesh position={[0, 0.79, 0.12]}>
        <boxGeometry args={[0.55, 0.025, 0.18]} />
        <meshStandardMaterial color='#3a4458' />
      </mesh>

      {/* Chair */}
      <group position={[0, 0, SEAT_OFFSET]}>
        <mesh position={[0, 0.45, 0]}>
          <boxGeometry args={[0.5, 0.07, 0.48]} />
          <meshStandardMaterial color='#232a3a' />
        </mesh>
        <mesh position={[0, 0.78, 0.3]}>
          <boxGeometry args={[0.5, 0.62, 0.06]} />
          <meshStandardMaterial color='#232a3a' />
        </mesh>
        <mesh position={[0, 0.22, 0]}>
          <cylinderGeometry args={[0.04, 0.04, 0.44, 8]} />
          <meshStandardMaterial color='#111521' />
        </mesh>
      </group>
    </group>
  )
}

function Room({
  room,
  color,
  deskStates
}: {
  room: OfficeRoom
  color: string
  deskStates: Map<string, CityState>
}) {
  const couchWidth = Math.max(2.2, room.lounge.length * 1.1 + 0.4)
  const couchZ = (room.lounge[0]?.z ?? room.z + room.d / 2 - 1.1) + 0.45

  return (
    <group>
      {/* Carpet */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[room.x, 0.012, room.z]}>
        <planeGeometry args={[room.w, room.d]} />
        <meshStandardMaterial color={color} transparent opacity={0.1} />
      </mesh>

      {/* Back and side walls; the front stays open to the corridor */}
      <mesh position={[room.x, WALL_H / 2, room.z - room.d / 2]}>
        <boxGeometry args={[room.w, WALL_H, 0.12]} />
        <meshStandardMaterial color='#222a3b' />
      </mesh>
      {[-1, 1].map(side => (
        <mesh key={side} position={[room.x + (side * room.w) / 2, WALL_H / 2, room.z]}>
          <boxGeometry args={[0.12, WALL_H, room.d]} />
          <meshStandardMaterial color='#222a3b' />
        </mesh>
      ))}
      {/* Glowing trim along the wall tops, in the department's color */}
      <mesh position={[room.x, WALL_H + 0.02, room.z - room.d / 2]}>
        <boxGeometry args={[room.w, 0.04, 0.14]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.8} />
      </mesh>
      {[-1, 1].map(side => (
        <mesh key={side} position={[room.x + (side * room.w) / 2, WALL_H + 0.02, room.z]}>
          <boxGeometry args={[0.14, 0.04, room.d]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.8} />
        </mesh>
      ))}

      {room.desks.map(desk => (
        <Desk key={desk.slug} x={desk.x} z={desk.z} state={deskStates.get(desk.slug) ?? null} />
      ))}

      {/* Lounge couch along the front, a plant in the corner */}
      <group position={[room.x, 0, couchZ]}>
        <mesh position={[0, 0.25, 0]}>
          <boxGeometry args={[couchWidth, 0.3, 0.6]} />
          <meshStandardMaterial color='#3b3f57' />
        </mesh>
        <mesh position={[0, 0.55, 0.26]}>
          <boxGeometry args={[couchWidth, 0.4, 0.12]} />
          <meshStandardMaterial color='#33374d' />
        </mesh>
      </group>
      <group position={[room.x + room.w / 2 - 0.55, 0, room.z - room.d / 2 + 0.55]}>
        <mesh position={[0, 0.2, 0]}>
          <cylinderGeometry args={[0.2, 0.16, 0.4, 10]} />
          <meshStandardMaterial color='#4b5568' />
        </mesh>
        <mesh position={[0, 0.62, 0]}>
          <icosahedronGeometry args={[0.32, 0]} />
          <meshStandardMaterial color='#2f9e6b' flatShading />
        </mesh>
      </group>

      <Html position={[room.x, WALL_H + 0.45, room.z - room.d / 2]} center zIndexRange={[12, 0]}>
        <div className='mc-office-room-label' style={{ borderColor: color }}>
          {room.name}
        </div>
      </Html>
    </group>
  )
}

function Counter({
  at,
  width,
  color,
  label
}: {
  at: OfficePoint
  width: number
  color: string
  label: string
}) {
  return (
    <group position={[at.x, 0, at.z]}>
      <mesh position={[0, 0.5, 0]}>
        <boxGeometry args={[width, 1, 0.7]} />
        <meshStandardMaterial color='#273045' />
      </mesh>
      <mesh position={[0, 1.02, 0]}>
        <boxGeometry args={[width + 0.1, 0.05, 0.8]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.5} />
      </mesh>
      <Html position={[0, 1.7, 0]} center zIndexRange={[12, 0]}>
        <div className='mc-office-room-label' style={{ borderColor: color }}>
          {label}
        </div>
      </Html>
    </group>
  )
}

function Engine({ at, online }: { at: OfficePoint; online: boolean }) {
  const light = useRef<THREE.MeshStandardMaterial>(null)

  useFrame(({ clock }) => {
    if (light.current) light.current.emissiveIntensity = online ? 0.6 + 0.4 * Math.sin(clock.elapsedTime * 3) : 0.35
  })

  const color = online ? '#4ade80' : '#f87171'

  return (
    <group position={[at.x, 0, at.z]}>
      <mesh position={[0, 0.9, 0]}>
        <boxGeometry args={[1, 1.8, 0.8]} />
        <meshStandardMaterial color='#1a2030' />
      </mesh>
      {[0.35, 0.75, 1.15, 1.55].map(y => (
        <mesh key={y} position={[0, y, 0.41]}>
          <boxGeometry args={[0.8, 0.06, 0.02]} />
          <meshStandardMaterial ref={y === 0.35 ? light : undefined} color={color} emissive={color} emissiveIntensity={0.6} />
        </mesh>
      ))}
      <Html position={[0, 2.35, 0]} center zIndexRange={[12, 0]}>
        <div className='mc-office-room-label' style={{ borderColor: color }}>
          Hermes · {online ? 'online' : 'offline'}
        </div>
      </Html>
    </group>
  )
}

/* ------------------------------------------------------------------ Agents */

function Character({
  agent,
  placement,
  layout,
  color,
  selected,
  reducedMotion,
  positions,
  onSelect
}: {
  agent: CityAgent
  placement: OfficePlacement
  layout: OfficeLayout
  color: string
  selected: boolean
  reducedMotion: boolean
  positions: Positions
  onSelect: (slug: string) => void
}) {
  const group = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  const legs = useRef<THREE.Group[]>([])
  const arms = useRef<THREE.Group[]>([])
  const ring = useRef<THREE.MeshStandardMaterial>(null)
  const pos = useRef(new THREE.Vector3(placement.x, 0, placement.z))
  const yaw = useRef(placement.facing)
  const route = useRef<OfficePoint[]>([])
  const targetKey = useRef(`${placement.x},${placement.z}`)
  const stateColor = stateColors[agent.state]

  useEffect(() => {
    positions.set(agent.slug, pos.current)

    return () => {
      positions.delete(agent.slug)
      document.body.style.cursor = ''
    }
  }, [agent.slug, positions])

  useEffect(() => {
    const key = `${placement.x},${placement.z}`

    if (key === targetKey.current) return
    targetKey.current = key
    const to = { x: placement.x, z: placement.z }

    if (reducedMotion) {
      route.current = []
      pos.current.set(to.x, 0, to.z)
    } else {
      route.current = officeRoute(layout, placement.roomIndex, { x: pos.current.x, z: pos.current.z }, to)
    }
  }, [placement, layout, reducedMotion])

  useFrame(({ clock }, delta) => {
    const g = group.current

    if (!g) return
    const t = clock.elapsedTime + placement.x
    const next = route.current[0]
    let walking = false

    if (next) {
      const dx = next.x - pos.current.x
      const dz = next.z - pos.current.z
      const dist = Math.hypot(dx, dz)

      if (dist < 0.03) {
        route.current.shift()
      } else {
        const step = Math.min(dist, WALK_SPEED * Math.min(delta, 0.05))

        pos.current.x += (dx / dist) * step
        pos.current.z += (dz / dist) * step
        yaw.current = turnToward(yaw.current, Math.atan2(-dx, -dz), delta * 10)
        walking = true
      }
    } else {
      yaw.current = turnToward(yaw.current, placement.facing, delta * 6)
    }

    g.position.set(pos.current.x, 0, pos.current.z)
    g.rotation.y = yaw.current

    const seated = !walking && (placement.pose === 'sit' || placement.pose === 'lounge')
    const typing = seated && placement.pose === 'sit' && agent.state === 'working'
    const motion = reducedMotion ? 0 : 1

    if (body.current) {
      const bob = walking ? Math.abs(Math.sin(t * 10)) * 0.05 : typing ? Math.sin(t * 14) * 0.012 : 0
      const sway = agent.state === 'blocked' && !walking ? Math.sin(t * 2) * 0.12 : 0

      body.current.position.y = (seated ? (placement.pose === 'lounge' ? -0.06 : 0.02) : 0) + bob * motion
      body.current.rotation.z = sway * motion
    }

    legs.current.forEach((leg, i) => {
      if (!leg) return
      leg.rotation.x = walking ? Math.sin(t * 10 + i * Math.PI) * 0.6 * motion : seated ? Math.PI / 2 : 0
    })

    arms.current.forEach((arm, i) => {
      if (!arm) return

      if (walking) arm.rotation.x = Math.sin(t * 10 + (i + 1) * Math.PI) * 0.5 * motion
      else if (typing) arm.rotation.x = 1.15 + Math.sin(t * 16 + i * 2) * 0.08 * motion
      else if (agent.state === 'needs_you' && i === 1) arm.rotation.x = Math.PI - 0.3 + Math.sin(t * 6) * 0.25 * motion
      else arm.rotation.x = 0
    })

    if (ring.current) {
      const urgent = agent.state === 'needs_you' || agent.state === 'blocked'
      const pulse = urgent && !reducedMotion ? 0.5 + 0.5 * Math.sin(t * 4) : 0.6

      ring.current.emissiveIntensity = selected ? 1.4 : 0.6 + pulse * 0.6
    }
  })

  function select(event: ThreeEvent<MouseEvent>) {
    event.stopPropagation()
    onSelect(agent.slug)
  }

  const showBubble = agent.state !== 'idle' && agent.state !== 'paused'

  return (
    <group
      ref={group}
      onClick={select}
      onPointerOver={event => {
        event.stopPropagation()
        document.body.style.cursor = 'pointer'
      }}
      onPointerOut={() => {
        document.body.style.cursor = ''
      }}
    >
      {/* State ring on the floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
        <ringGeometry args={[0.38, selected ? 0.56 : 0.48, 28]} />
        <meshStandardMaterial ref={ring} color={stateColor} emissive={stateColor} emissiveIntensity={0.8} />
      </mesh>

      <group ref={body}>
        {/* Legs pivot at the hip */}
        {[-0.11, 0.11].map((lx, i) => (
          <group
            key={lx}
            position={[lx, 0.48, 0]}
            ref={hip => {
              if (hip) legs.current[i] = hip
            }}
          >
            <mesh position={[0, -0.23, 0]}>
              <boxGeometry args={[0.13, 0.46, 0.14]} />
              <meshStandardMaterial color='#1f2533' />
            </mesh>
          </group>
        ))}
        {/* Torso */}
        <mesh position={[0, 0.82, 0]}>
          <capsuleGeometry args={[0.24, 0.32, 6, 14]} />
          <meshStandardMaterial color={color} roughness={0.5} />
        </mesh>
        {/* Arms pivot at the shoulder */}
        {[-0.31, 0.31].map((ax, i) => (
          <group
            key={ax}
            position={[ax, 1.02, 0]}
            ref={shoulder => {
              if (shoulder) arms.current[i] = shoulder
            }}
          >
            <mesh position={[0, -0.18, 0]}>
              <boxGeometry args={[0.1, 0.36, 0.1]} />
              <meshStandardMaterial color={color} roughness={0.5} />
            </mesh>
          </group>
        ))}
        {/* Head, with eyes on the front so you can see which way they face */}
        <mesh position={[0, 1.37, 0]}>
          <sphereGeometry args={[0.24, 20, 16]} />
          <meshStandardMaterial color='#f1e4d3' roughness={0.6} />
        </mesh>
        {[-0.08, 0.08].map(ex => (
          <mesh key={ex} position={[ex, 1.4, -0.215]}>
            <sphereGeometry args={[0.035, 8, 8]} />
            <meshStandardMaterial color='#111827' />
          </mesh>
        ))}
        {/* Visor band in the state color */}
        <mesh position={[0, 1.5, 0]}>
          <torusGeometry args={[0.22, 0.03, 8, 24]} />
          <meshStandardMaterial color={stateColor} emissive={stateColor} emissiveIntensity={0.7} />
        </mesh>
      </group>

      <Html position={[0, 2.05, 0]} center zIndexRange={[14, 0]} style={{ pointerEvents: 'none' }}>
        <div className='mc-office-tag' data-state={agent.state} data-selected={selected ? 'true' : undefined}>
          <strong>{agent.name}</strong>
          {showBubble && <span>{selected ? agent.bubble : shortText(agent.bubble)}</span>}
        </div>
      </Html>
    </group>
  )
}

/* ------------------------------------------------------------------ Camera */

export type CameraRequest = { id: number; kind: 'zoom-in' | 'zoom-out' | 'reset' }

function CameraRig({
  layout,
  follow,
  positions,
  request,
  touchLocked
}: {
  layout: OfficeLayout
  follow: string | null
  positions: Positions
  request: CameraRequest | null
  touchLocked: boolean
}) {
  const controls = useThree(state => state.controls) as unknown as {
    target: THREE.Vector3
    minZoom: number
    maxZoom: number
    update: () => void
  } | null
  const camera = useThree(state => state.camera)
  const size = useThree(state => state.size)
  const gl = useThree(state => state.gl)
  const fitted = useRef('')
  const goal = useRef(new THREE.Vector3())
  const handled = useRef(0)

  // While the camera is locked on a phone, a swipe over the office scrolls the page instead.
  useEffect(() => {
    gl.domElement.style.touchAction = touchLocked ? 'pan-y' : 'none'
  }, [gl, touchLocked, controls])

  // Fit the whole floor in view when the office or the panel size changes, or on Reset view.
  useEffect(() => {
    const reset = request?.kind === 'reset' && request.id !== handled.current
    const key = `${layout.width}x${layout.depth}@${size.width}x${size.height}`

    if (!controls || (fitted.current === key && !reset)) return
    if (reset) handled.current = request.id
    fitted.current = key
    const span = layout.width + layout.depth
    const zoom = Math.max(6, Math.min(size.width / (span * 0.78), size.height / (span * 0.45 + 3)))
    const ortho = camera as THREE.OrthographicCamera

    controls.target.set(layout.center.x, 0, layout.center.z)
    camera.position.set(layout.center.x + 22, 22, layout.center.z + 22)
    ortho.zoom = zoom
    ortho.updateProjectionMatrix()
    controls.minZoom = zoom * 0.6
    controls.maxZoom = zoom * 4
    controls.update()
  }, [camera, controls, layout, size.width, size.height, request])

  // The zoom buttons, for when the scroll wheel is left to the page.
  useEffect(() => {
    if (!controls || !request || request.kind === 'reset' || request.id === handled.current) return
    handled.current = request.id
    const ortho = camera as THREE.OrthographicCamera
    const factor = request.kind === 'zoom-in' ? 1.25 : 0.8

    ortho.zoom = Math.min(controls.maxZoom, Math.max(controls.minZoom, ortho.zoom * factor))
    ortho.updateProjectionMatrix()
    controls.update()
  }, [camera, controls, request])

  // Keep the camera on the agent you picked as it walks, the way you would follow someone around.
  useFrame(() => {
    if (!controls || !follow) return
    const at = positions.get(follow)

    if (!at) return
    goal.current.set(at.x, 0, at.z)
    const before = controls.target.clone()

    controls.target.lerp(goal.current, 0.08)
    camera.position.add(controls.target.clone().sub(before))
    controls.update()
  })

  return null
}

/* ------------------------------------------------------------------ Scene */

export type BotOfficeSceneProps = {
  layout: OfficeLayout
  agents: Map<string, CityAgent>
  engineOnline: boolean
  selected: string | null
  following: boolean
  reducedMotion: boolean

  /** False while the office is scrolled out of view or the tab is hidden: drawing stops. */
  active: boolean

  /** The scroll wheel zooms only after you click into the office, so it never traps page scrolling. */
  wheelZoom: boolean

  /** On touch screens the camera stays still until you unlock it, so swipes scroll the page. */
  touchLocked: boolean
  cameraRequest: CameraRequest | null
  onSelect: (slug: string | null) => void
}

export default function BotOfficeScene({
  layout,
  agents,
  engineOnline,
  selected,
  following,
  reducedMotion,
  active,
  wheelZoom,
  touchLocked,
  cameraRequest,
  onSelect
}: BotOfficeSceneProps) {
  const positions = useMemo<Positions>(() => new Map(), [])

  const deskStates = useMemo(() => {
    const map = new Map<string, CityState>()

    for (const p of layout.placements) map.set(p.slug, p.state)

    return map
  }, [layout])

  const floor = { w: layout.width + 6, d: layout.depth + 6 }

  return (
    <Canvas
      orthographic
      dpr={[1, 1.75]}
      frameloop={active ? 'always' : 'never'}
      camera={{ position: [22, 22, 22], zoom: 20, near: -200, far: 400 }}
      gl={{ antialias: true, alpha: true }}
      onPointerMissed={() => onSelect(null)}
      aria-label='Bot City office'
    >
      <ambientLight intensity={0.55} />
      <hemisphereLight args={['#c7d2fe', '#0b0f17', 0.55]} />
      <directionalLight position={[12, 20, 10]} intensity={1.15} />
      <pointLight position={[layout.review.x, 3, layout.review.z]} intensity={14} distance={9} color='#fbbf24' />

      {/* Building floor and the hall */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[layout.center.x, 0, layout.center.z]}>
        <planeGeometry args={[floor.w, floor.d]} />
        <meshStandardMaterial color='#121722' roughness={0.9} />
      </mesh>
      <gridHelper
        args={[Math.max(floor.w, floor.d), Math.round(Math.max(floor.w, floor.d)), '#1d2433', '#171d29']}
        position={[layout.center.x, 0.005, layout.center.z]}
      />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[layout.hall.x, 0.01, layout.hall.z]}>
        <planeGeometry args={[layout.hall.w, layout.hall.d]} />
        <meshStandardMaterial color='#1a2131' roughness={0.8} />
      </mesh>

      {layout.rooms.map((room, i) => (
        <Room key={room.id} room={room} color={roomColors[i % roomColors.length]} deskStates={deskStates} />
      ))}

      <Counter at={layout.review} width={3.2} color='#fbbf24' label='Your desk' />
      <Counter at={layout.help} width={2.2} color='#f87171' label='Help desk' />
      <Engine at={layout.engine} online={engineOnline} />

      {layout.placements.map(placement => {
        const agent = agents.get(placement.slug)

        if (!agent) return null

        return (
          <Character
            key={placement.slug}
            agent={agent}
            placement={placement}
            layout={layout}
            color={roomColors[placement.roomIndex % roomColors.length]}
            selected={selected === placement.slug}
            reducedMotion={reducedMotion}
            positions={positions}
            onSelect={onSelect}
          />
        )
      })}

      <OrbitControls
        makeDefault
        enabled={!touchLocked}
        enableZoom={wheelZoom}
        enableDamping
        minPolarAngle={0.45}
        maxPolarAngle={1.15}
        screenSpacePanning
      />
      <CameraRig
        layout={layout}
        follow={following ? selected : null}
        positions={positions}
        request={cameraRequest}
        touchLocked={touchLocked}
      />
    </Canvas>
  )
}
