'use client'

/**
 * The 3D office for Bot City, in the style of Claw3D's isometric office: a warm wood floor inside
 * two walls with windows, rows of desks with glowing screens, a lounge, a meeting table and a help
 * desk, and blocky little people who walk between them as their real state changes. Positions all
 * come from officeLayout(); this file only draws them and animates the walks.
 *
 * The furniture is the low-poly set Claw3D ships (see public/models/office/NOTICE.txt), loaded from
 * this site, so the dashboard's content security policy needs no change. Each model is measured
 * once, stood on the floor, centred, and given lit materials so it shades like the rest of the room.
 */

import { Suspense, useEffect, useMemo, useRef, useState } from 'react'

import * as THREE from 'three'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { Html, OrbitControls, useGLTF } from '@react-three/drei'

import type { CityAgent, CityState } from '@/lib/mission-control/bot-city'
import {
  SEAT_OFFSET,
  officeRoute,
  stateColors,
  type OfficeDecor,
  type OfficeDecorKind,
  type OfficeDesk,
  type OfficeLayout,
  type OfficePlacement,
  type OfficePoint
} from '@/lib/mission-control/bot-office'
import { setIdCardHover } from '@/lib/id-card-cursor'

/** Shirt colors, one per department, in desk order. */
const teamColors = ['#3b82f6', '#14b8a6', '#ec4899', '#f59e0b', '#8b5cf6', '#f97316', '#10b981', '#0ea5e9', '#e11d48', '#84cc16']

const screenColors: Record<CityState, string | null> = {
  working: '#34d399',
  queued: '#60a5fa',
  waiting_engine: '#fb923c',
  needs_you: '#fbbf24',
  blocked: '#f87171',
  idle: null,
  paused: null
}

const MODEL_DIR = '/models/office'

/** Every model is scaled by the same amount so the furniture keeps its proportions. */
const FURNITURE_SCALE = 2.1

const models = {
  desk: 'desk.glb',
  chair: 'chairDesk.glb',
  bookcase: 'bookcaseClosed.glb',
  plant: 'pottedPlant.glb',
  plantSmall: 'plantSmall1.glb',
  lamp: 'lampRoundFloor.glb',
  sofa: 'loungeSofa.glb',
  loungeChair: 'loungeDesignChair.glb',
  coffeeTable: 'tableCoffee.glb',
  meetingTable: 'tableRound.glb',
  meetingChair: 'chairModernCushion.glb',
  helpDesk: 'deskCorner.glb',
  cabinet: 'kitchenCabinet.glb',
  coffeeMachine: 'kitchenCoffeeMachine.glb',
  fridge: 'kitchenFridgeSmall.glb'
} as const

type ModelKind = keyof typeof models

const extraScale: Partial<Record<ModelKind, number>> = { plantSmall: 3.2, coffeeMachine: 1.3 }

// Start loading the models as soon as this file arrives. Draco and Meshopt stay off: these files
// use neither, and Meshopt's decoder compiles WebAssembly, which the dashboard's policy blocks.
for (const file of Object.values(models)) useGLTF.preload(`${MODEL_DIR}/${file}`, false, false)

const WALK_SPEED = 2.2
const WALL_H = 2.6

type Positions = Map<string, THREE.Vector3>

function hash(text: string) {
  let h = 2166136261

  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }

  return h >>> 0
}

function shortText(text: string, max = 44) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function turnToward(current: number, target: number, amount: number) {
  let diff = target - current

  while (diff > Math.PI) diff -= Math.PI * 2
  while (diff < -Math.PI) diff += Math.PI * 2

  return current + diff * Math.min(1, amount)
}

/** Tells the site's drawn cursor that it is over something it can click. */
function hover(on: boolean) {
  setIdCardHover(on)
}

/* ------------------------------------------------------------------ Furniture */

/**
 * One furniture model, standing on the floor at (x, z). facing is the way its front points, in the
 * agents' convention (0 faces the back wall); the models' own fronts point the other way, so they
 * turn half a circle more.
 */
function Model({
  kind,
  x,
  z,
  facing = 0,
  y = 0
}: {
  kind: ModelKind
  x: number
  z: number
  facing?: number
  y?: number
}) {
  const { scene } = useGLTF(`${MODEL_DIR}/${models[kind]}`, false, false)

  const object = useMemo(() => {
    const copy = scene.clone(true)

    copy.traverse(child => {
      const mesh = child as THREE.Mesh

      if (!mesh.isMesh) return
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material]

      const lit = list.map(material => {
        const flat = material as THREE.MeshBasicMaterial

        return new THREE.MeshLambertMaterial({
          color: flat.color ? flat.color.clone() : new THREE.Color('#ffffff'),
          transparent: flat.transparent,
          opacity: flat.opacity
        })
      })

      mesh.material = Array.isArray(mesh.material) ? lit : lit[0]
    })

    const box = new THREE.Box3().setFromObject(copy)
    const center = box.getCenter(new THREE.Vector3())
    const holder = new THREE.Group()

    copy.position.set(-center.x, -box.min.y, -center.z)
    holder.add(copy)
    holder.scale.setScalar(FURNITURE_SCALE * (extraScale[kind] ?? 1))

    return holder
  }, [scene, kind])

  useEffect(
    () => () => {
      object.traverse(child => {
        const mesh = child as THREE.Mesh

        if (!mesh.isMesh) return
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material]

        list.forEach(material => material.dispose())
      })
    },
    [object]
  )

  return <primitive object={object} position={[x, y, z]} rotation={[0, facing + Math.PI, 0]} />
}

/** A monitor on the desk; its glass glows in the agent's state color and scrolls while it works. */
function Screen({ state }: { state: CityState | null }) {
  const color = state ? screenColors[state] : null
  const lines = useRef<THREE.Group>(null)

  useFrame(({ clock }) => {
    if (!lines.current || state !== 'working') return
    const t = clock.elapsedTime

    lines.current.children.forEach((child, i) => {
      const material = (child as THREE.Mesh).material as THREE.MeshBasicMaterial

      material.opacity = 0.35 + 0.65 * Math.max(0, Math.sin(t * 2.2 + i * 1.4))
    })
  })

  return (
    <group position={[0, 0.81, -0.12]}>
      <mesh position={[0, 0.015, -0.04]}>
        <boxGeometry args={[0.22, 0.03, 0.16]} />
        <meshLambertMaterial color='#334155' />
      </mesh>
      <mesh position={[0, 0.13, -0.05]}>
        <boxGeometry args={[0.05, 0.22, 0.04]} />
        <meshLambertMaterial color='#334155' />
      </mesh>
      <mesh position={[0, 0.42, -0.02]}>
        <boxGeometry args={[0.82, 0.5, 0.05]} />
        <meshLambertMaterial color='#1e293b' />
      </mesh>
      <mesh position={[0, 0.42, 0.007]}>
        <planeGeometry args={[0.74, 0.42]} />
        <meshBasicMaterial color={color ?? '#0f172a'} />
      </mesh>
      {state === 'working' && (
        <group ref={lines} position={[0, 0.42, 0.012]}>
          {[0.5, 0.32, 0.44, 0.24, 0.38].map((w, i) => (
            <mesh key={i} position={[-0.3 + w / 2, 0.14 - i * 0.07, 0]}>
              <planeGeometry args={[w, 0.03]} />
              <meshBasicMaterial color='#064e3b' transparent opacity={0.8} />
            </mesh>
          ))}
        </group>
      )}
      <mesh position={[0, 0.015, 0.24]}>
        <boxGeometry args={[0.46, 0.025, 0.15]} />
        <meshLambertMaterial color='#e2e8f0' />
      </mesh>
      <mesh position={[0.42, 0.06, 0.18]}>
        <cylinderGeometry args={[0.045, 0.04, 0.11, 12]} />
        <meshLambertMaterial color='#f8fafc' />
      </mesh>
    </group>
  )
}

function Workstation({ desk, state }: { desk: OfficeDesk; state: CityState | null }) {
  return (
    <group>
      <Model kind='desk' x={desk.x} z={desk.z} facing={Math.PI} />
      <group position={[desk.x, 0, desk.z]}>
        <Screen state={state} />
      </group>
      <Model kind='chair' x={desk.x} z={desk.z + SEAT_OFFSET + 0.1} facing={0} />
    </group>
  )
}

const modelFor: Partial<Record<OfficeDecorKind, ModelKind>> = {
  bookcase: 'bookcase',
  plant: 'plant',
  plantSmall: 'plantSmall',
  lamp: 'lamp',
  sofa: 'sofa',
  loungeChair: 'loungeChair',
  coffeeTable: 'coffeeTable',
  meetingTable: 'meetingTable',
  meetingChair: 'meetingChair',
  helpDesk: 'helpDesk',
  cabinet: 'cabinet',
  coffeeMachine: 'coffeeMachine',
  fridge: 'fridge'
}

function Decor({ decor, review }: { decor: OfficeDecor; review: OfficePoint }) {
  if (decor.kind === 'rug') {
    const meeting = decor.x === review.x && decor.z === review.z

    return (
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[decor.x, 0.012, decor.z]}>
        <planeGeometry args={[decor.w ?? 3, decor.d ?? 3]} />
        <meshLambertMaterial color={meeting ? '#5b6b8c' : '#8a7560'} />
      </mesh>
    )
  }

  const kind = modelFor[decor.kind]

  if (!kind) return null

  // The coffee machine sits on top of the cabinet.
  return <Model kind={kind} x={decor.x} z={decor.z} facing={decor.rotation} y={decor.kind === 'coffeeMachine' ? 0.95 : 0} />
}

/** Warm wooden boards, drawn once into a texture so nothing is fetched. */
function useFloorTexture(width: number, depth: number) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')

    canvas.width = 512
    canvas.height = 512
    const g = canvas.getContext('2d')

    if (g) {
      const shades = ['#c9a57a', '#c39d71', '#cfac82', '#bf986c', '#c7a276']
      const board = 512 / 8

      for (let row = 0; row < 8; row++) {
        let x = -((row * 97) % 180)

        while (x < 512) {
          const length = 180 + ((row * 31 + Math.abs(x)) % 120)

          g.fillStyle = shades[(row * 7 + Math.floor(Math.abs(x) / 37)) % shades.length]
          g.fillRect(x, row * board, length, board)
          g.fillStyle = 'rgba(80, 52, 28, 0.35)'
          g.fillRect(x, row * board, 2, board)
          x += length
        }

        g.fillStyle = 'rgba(80, 52, 28, 0.4)'
        g.fillRect(0, row * board + board - 2, 512, 2)
      }
    }

    const map = new THREE.CanvasTexture(canvas)

    map.wrapS = map.wrapT = THREE.RepeatWrapping
    map.repeat.set(width / 4, depth / 4)
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy = 4

    return map
  }, [width, depth])

  useEffect(() => () => texture.dispose(), [texture])

  return texture
}

function Room({ layout }: { layout: OfficeLayout }) {
  const floor = useFloorTexture(layout.width, layout.depth)
  const back = -layout.depth / 2
  const left = -layout.width / 2
  const windows = Math.max(2, Math.floor(layout.width / 5))

  return (
    <group>
      {/* Ground outside the office */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
        <planeGeometry args={[layout.width + 40, layout.depth + 40]} />
        <meshLambertMaterial color='#273238' />
      </mesh>

      {/* Office floor and its open edges */}
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[layout.width, layout.depth]} />
        <meshLambertMaterial map={floor} />
      </mesh>
      <mesh position={[0, -0.05, layout.depth / 2 + 0.04]}>
        <boxGeometry args={[layout.width, 0.1, 0.08]} />
        <meshLambertMaterial color='#8a6a48' />
      </mesh>
      <mesh position={[layout.width / 2 + 0.04, -0.05, 0]}>
        <boxGeometry args={[0.08, 0.1, layout.depth]} />
        <meshLambertMaterial color='#8a6a48' />
      </mesh>

      {/* Back and left walls; the two walls on the camera's side are cut away like a doll's house */}
      <mesh position={[0, WALL_H / 2, back - 0.1]}>
        <boxGeometry args={[layout.width + 0.4, WALL_H, 0.2]} />
        <meshLambertMaterial color='#ece4d6' />
      </mesh>
      <mesh position={[left - 0.1, WALL_H / 2, 0]}>
        <boxGeometry args={[0.2, WALL_H, layout.depth]} />
        <meshLambertMaterial color='#e3d9c8' />
      </mesh>
      <mesh position={[0, 0.08, back + 0.02]}>
        <boxGeometry args={[layout.width, 0.16, 0.04]} />
        <meshLambertMaterial color='#9b7b57' />
      </mesh>
      <mesh position={[left + 0.02, 0.08, 0]}>
        <boxGeometry args={[0.04, 0.16, layout.depth]} />
        <meshLambertMaterial color='#9b7b57' />
      </mesh>

      {Array.from({ length: windows }, (_, i) => {
        const x = -layout.width / 2 + ((i + 0.5) * layout.width) / windows

        return (
          <group key={i} position={[x, 1.6, back + 0.02]}>
            <mesh>
              <boxGeometry args={[1.9, 1.2, 0.05]} />
              <meshLambertMaterial color='#f8fafc' />
            </mesh>
            <mesh position={[0, 0, 0.03]}>
              <planeGeometry args={[1.74, 1.04]} />
              <meshBasicMaterial color='#a9d4f5' />
            </mesh>
            <mesh position={[0, 0, 0.04]}>
              <boxGeometry args={[0.05, 1.04, 0.02]} />
              <meshLambertMaterial color='#f8fafc' />
            </mesh>
          </group>
        )
      })}
    </group>
  )
}

/** A thin strip in the department's color behind its desks, so teams read at a glance. */
function TeamStrips({ layout }: { layout: OfficeLayout }) {
  return (
    <group>
      {layout.teams.map(team => (
        <mesh key={team.id} rotation={[-Math.PI / 2, 0, 0]} position={[team.x, 0.015, team.z]}>
          <planeGeometry args={[team.w, 0.14]} />
          <meshBasicMaterial color={teamColors[team.roomIndex % teamColors.length]} />
        </mesh>
      ))}
    </group>
  )
}

/** The Hermes server rack: its lights blink while the engine checks in. */
function Engine({ at, online }: { at: OfficePoint; online: boolean }) {
  const light = useRef<THREE.MeshBasicMaterial>(null)

  useFrame(({ clock }) => {
    if (light.current) light.current.opacity = online ? 0.6 + 0.4 * Math.sin(clock.elapsedTime * 3) : 0.9
  })

  const color = online ? '#4ade80' : '#f87171'

  return (
    <group position={[at.x, 0, at.z]}>
      <mesh position={[0, 0.95, 0]}>
        <boxGeometry args={[0.9, 1.9, 0.8]} />
        <meshLambertMaterial color='#334155' />
      </mesh>
      {[0.4, 0.7, 1.0, 1.3, 1.6].map((y, i) => (
        <group key={y} position={[0, y, 0.41]}>
          <mesh>
            <boxGeometry args={[0.76, 0.2, 0.02]} />
            <meshLambertMaterial color='#1e293b' />
          </mesh>
          <mesh position={[0.28, 0, 0.012]}>
            <planeGeometry args={[0.07, 0.07]} />
            <meshBasicMaterial ref={i === 0 ? light : undefined} color={color} transparent />
          </mesh>
          <mesh position={[0.17, 0, 0.012]}>
            <planeGeometry args={[0.07, 0.07]} />
            <meshBasicMaterial color={color} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

function Sign({ at, text, tone, height }: { at: OfficePoint; text: string; tone: string; height: number }) {
  return (
    <Html position={[at.x, height, at.z]} center zIndexRange={[12, 0]} style={{ pointerEvents: 'none' }}>
      <div className='mc-office-sign' style={{ borderColor: tone }}>
        {text}
      </div>
    </Html>
  )
}

/* ------------------------------------------------------------------ Agents */

const skins = ['#f3cfb1', '#e7b48f', '#c98b62', '#9a6342', '#6b4430']
const hairs = ['#1f1a17', '#3b2a1e', '#6b4226', '#c9a063', '#a3a3a3', '#b4532a', '#111827']
const trousers = ['#1f2937', '#334155', '#3f3f46', '#1e3a5f', '#4b3b2a', '#374151']
const shoes = ['#111827', '#3f2a1d', '#f8fafc', '#1f2937']

/** Each agent keeps the same look from its id, whatever it is called. */
function looksFor(slug: string) {
  const h = hash(slug)

  return {
    skin: skins[h % skins.length],
    hair: hairs[(h >>> 3) % hairs.length],
    hairStyle: (h >>> 6) % 4,
    trousers: trousers[(h >>> 9) % trousers.length],
    shoes: shoes[(h >>> 12) % shoes.length],
    glasses: (h >>> 15) % 4 === 0
  }
}

function Character({
  agent,
  placement,
  layout,
  shirt,
  selected,
  reducedMotion,
  positions,
  onSelect
}: {
  agent: CityAgent
  placement: OfficePlacement
  layout: OfficeLayout
  shirt: string
  selected: boolean
  reducedMotion: boolean
  positions: Positions
  onSelect: (slug: string) => void
}) {
  const group = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  const thighs = useRef<THREE.Group[]>([])
  const shins = useRef<THREE.Group[]>([])
  const arms = useRef<THREE.Group[]>([])
  const badge = useRef<THREE.Mesh>(null)
  const pos = useRef(new THREE.Vector3(placement.x, 0, placement.z))
  const yaw = useRef(placement.facing)
  const route = useRef<OfficePoint[]>([])
  const targetKey = useRef(`${placement.x},${placement.z}`)
  const [hovered, setHovered] = useState(false)
  const looks = useMemo(() => looksFor(agent.slug), [agent.slug])
  const phase = useMemo(() => (hash(agent.slug) % 100) / 10, [agent.slug])
  const stateColor = stateColors[agent.state]

  useEffect(() => {
    positions.set(agent.slug, pos.current)

    return () => {
      positions.delete(agent.slug)
    }
  }, [agent.slug, positions])

  // If the agent goes away while the pointer is on it, the cursor must not stay in its pointing state.
  useEffect(() => () => hover(false), [])

  useEffect(() => {
    const key = `${placement.x},${placement.z}`

    if (key === targetKey.current) return
    targetKey.current = key
    const to = { x: placement.x, z: placement.z }

    if (reducedMotion) {
      route.current = []
      pos.current.set(to.x, 0, to.z)
    } else {
      route.current = officeRoute(layout, { x: pos.current.x, z: pos.current.z }, to)
    }
  }, [placement, layout, reducedMotion])

  useFrame(({ clock }, delta) => {
    const g = group.current

    if (!g) return
    const t = clock.elapsedTime + phase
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

    const seated = !walking && placement.pose === 'sit'
    const typing = seated && placement.zone === 'desk' && agent.state === 'working'
    const motion = reducedMotion ? 0 : 1
    const swing = walking ? Math.sin(t * 9) * 0.55 * motion : 0

    if (body.current) {
      // Seated, the hips drop to the seat; walking, the body bobs a little.
      const bob = walking ? Math.abs(Math.sin(t * 9)) * 0.03 * motion : typing ? Math.sin(t * 14) * 0.008 * motion : 0

      body.current.position.y = (seated ? -0.17 : 0) + bob
      body.current.rotation.z = agent.state === 'blocked' && !walking ? Math.sin(t * 1.8) * 0.06 * motion : 0
    }

    thighs.current.forEach((thigh, i) => {
      if (thigh) thigh.rotation.x = seated ? Math.PI / 2 : i === 0 ? swing : -swing
    })
    shins.current.forEach((shin, i) => {
      if (!shin) return
      const lift = Math.max(0, i === 0 ? -swing : swing)

      shin.rotation.x = seated ? -Math.PI / 2 : -lift * 0.8
    })
    arms.current.forEach((arm, i) => {
      if (!arm) return
      if (walking) arm.rotation.x = i === 0 ? -swing : swing
      else if (typing) arm.rotation.x = 1.2 + Math.sin(t * 16 + i * 2) * 0.07 * motion
      else if (agent.state === 'needs_you' && i === 1) arm.rotation.x = Math.PI - 0.25 + Math.sin(t * 5) * 0.2 * motion
      else if (seated) arm.rotation.x = 0.5
      else arm.rotation.x = 0
    })

    if (badge.current) {
      badge.current.rotation.y = motion ? t * 1.6 : 0
      badge.current.position.y = 2.02 + (motion ? Math.sin(t * 2.4) * 0.04 : 0) + (seated ? -0.17 : 0)
    }
  })

  function select(event: ThreeEvent<MouseEvent>) {
    event.stopPropagation()
    onSelect(agent.slug)
  }

  const urgent = agent.state === 'needs_you' || agent.state === 'blocked'
  const showTag = selected || hovered || agent.state !== 'idle'
  const showBubble = selected || hovered || urgent

  return (
    <group
      ref={group}
      onClick={select}
      onPointerOver={event => {
        event.stopPropagation()
        setHovered(true)
        hover(true)
      }}
      onPointerOut={() => {
        setHovered(false)
        hover(false)
      }}
    >
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <circleGeometry args={[0.34, 20]} />
        <meshBasicMaterial color='#000000' transparent opacity={0.18} depthWrite={false} />
      </mesh>
      {selected && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.025, 0]}>
          <ringGeometry args={[0.42, 0.52, 32]} />
          <meshBasicMaterial color='#fbbf24' />
        </mesh>
      )}

      {/* A click target a little bigger than the body, so small people are easy to pick */}
      <mesh position={[0, 0.9, 0]}>
        <boxGeometry args={[0.7, 1.8, 0.6]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      <group ref={body}>
        {/* Legs: thigh from the hip, shin from the knee, then a shoe */}
        {[-0.1, 0.1].map((lx, i) => (
          <group
            key={lx}
            position={[lx, 0.66, 0]}
            ref={hip => {
              if (hip) thighs.current[i] = hip
            }}
          >
            <mesh position={[0, -0.16, 0]}>
              <boxGeometry args={[0.15, 0.32, 0.17]} />
              <meshLambertMaterial color={looks.trousers} />
            </mesh>
            <group
              position={[0, -0.32, 0]}
              ref={knee => {
                if (knee) shins.current[i] = knee
              }}
            >
              <mesh position={[0, -0.14, 0]}>
                <boxGeometry args={[0.14, 0.28, 0.16]} />
                <meshLambertMaterial color={looks.trousers} />
              </mesh>
              <mesh position={[0, -0.3, -0.04]}>
                <boxGeometry args={[0.15, 0.07, 0.25]} />
                <meshLambertMaterial color={looks.shoes} />
              </mesh>
            </group>
          </group>
        ))}

        {/* Torso: shirt in the department's color, with a light collar */}
        <mesh position={[0, 0.92, 0]}>
          <boxGeometry args={[0.44, 0.52, 0.25]} />
          <meshLambertMaterial color={shirt} />
        </mesh>
        <mesh position={[0, 1.16, -0.005]}>
          <boxGeometry args={[0.3, 0.05, 0.255]} />
          <meshLambertMaterial color='#f8fafc' />
        </mesh>

        {/* Arms from the shoulder, ending in a hand */}
        {[-0.29, 0.29].map((ax, i) => (
          <group
            key={ax}
            position={[ax, 1.14, 0]}
            ref={shoulder => {
              if (shoulder) arms.current[i] = shoulder
            }}
          >
            <mesh position={[0, -0.21, 0]}>
              <boxGeometry args={[0.13, 0.42, 0.14]} />
              <meshLambertMaterial color={shirt} />
            </mesh>
            <mesh position={[0, -0.47, 0]}>
              <boxGeometry args={[0.11, 0.1, 0.11]} />
              <meshLambertMaterial color={looks.skin} />
            </mesh>
          </group>
        ))}

        {/* Neck and head, with the face on the front (negative z) and hair */}
        <mesh position={[0, 1.22, 0]}>
          <boxGeometry args={[0.12, 0.06, 0.12]} />
          <meshLambertMaterial color={looks.skin} />
        </mesh>
        <mesh position={[0, 1.42, 0]}>
          <boxGeometry args={[0.36, 0.36, 0.33]} />
          <meshLambertMaterial color={looks.skin} />
        </mesh>
        {[-0.08, 0.08].map(ex => (
          <mesh key={ex} position={[ex, 1.44, -0.168]}>
            <boxGeometry args={[0.05, 0.06, 0.01]} />
            <meshBasicMaterial color='#111827' />
          </mesh>
        ))}
        <mesh position={[0, 1.34, -0.168]}>
          <boxGeometry args={[0.1, 0.025, 0.01]} />
          <meshBasicMaterial color='#7f1d1d' />
        </mesh>
        {looks.glasses && (
          <mesh position={[0, 1.445, -0.175]}>
            <boxGeometry args={[0.3, 0.025, 0.012]} />
            <meshBasicMaterial color='#111827' />
          </mesh>
        )}
        {looks.hairStyle !== 3 && (
          <>
            <mesh position={[0, 1.62, 0.02]}>
              <boxGeometry args={[0.38, looks.hairStyle === 1 ? 0.16 : 0.08, 0.36]} />
              <meshLambertMaterial color={looks.hair} />
            </mesh>
            <mesh position={[0, 1.47, 0.16]}>
              <boxGeometry args={[0.38, looks.hairStyle === 2 ? 0.42 : 0.26, 0.06]} />
              <meshLambertMaterial color={looks.hair} />
            </mesh>
          </>
        )}
        {looks.hairStyle === 2 && (
          <mesh position={[0, 1.6, 0.24]}>
            <boxGeometry args={[0.14, 0.14, 0.12]} />
            <meshLambertMaterial color={looks.hair} />
          </mesh>
        )}
      </group>

      {/* A status gem above the head, in the state's color */}
      <mesh ref={badge} position={[0, 2.02, 0]}>
        <octahedronGeometry args={[0.11, 0]} />
        <meshBasicMaterial color={stateColor} />
      </mesh>

      {showTag && (
        <Html position={[0, 2.3, 0]} center zIndexRange={[14, 0]} style={{ pointerEvents: 'none' }}>
          <div className='mc-office-tag' data-state={agent.state} data-selected={selected ? 'true' : undefined}>
            <strong>{agent.name}</strong>
            {showBubble && agent.bubble && <span>{selected ? agent.bubble : shortText(agent.bubble)}</span>}
          </div>
        </Html>
      )}
    </group>
  )
}

/* ------------------------------------------------------------------ Camera */

export type CameraRequest = { id: number; kind: 'zoom-in' | 'zoom-out' | 'reset' }

/* eslint-disable react-hooks/immutability -- three.js cameras, controls and canvases are moved by changing them in place */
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

  // Fit the whole office in view when it or the panel changes size, or on Show the whole office.
  useEffect(() => {
    const reset = request?.kind === 'reset' && request.id !== handled.current
    const key = `${layout.width}x${layout.depth}@${size.width}x${size.height}`

    if (!controls || (fitted.current === key && !reset)) return
    if (reset && request) handled.current = request.id
    fitted.current = key
    const span = layout.width + layout.depth
    const zoom = Math.max(8, Math.min(size.width / (span * 0.72 + 1), size.height / (span * 0.42 + 3.2)))
    const ortho = camera as THREE.OrthographicCamera

    controls.target.set(layout.center.x, 0.6, layout.center.z)
    camera.position.set(layout.center.x + 24, 22, layout.center.z + 24)
    ortho.zoom = zoom
    ortho.updateProjectionMatrix()
    controls.minZoom = zoom * 0.7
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

  // Keep the camera on the agent you picked as it walks.
  useFrame(() => {
    if (!controls || !follow) return
    const at = positions.get(follow)

    if (!at) return
    goal.current.set(at.x, 0.6, at.z)
    const before = controls.target.clone()

    controls.target.lerp(goal.current, 0.08)
    camera.position.add(controls.target.clone().sub(before))
    controls.update()
  })

  return null
}
/* eslint-enable react-hooks/immutability */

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

  return (
    <Canvas
      orthographic
      dpr={[1, 1.75]}
      frameloop={active ? 'always' : 'never'}
      camera={{ position: [24, 22, 24], zoom: 30, near: -200, far: 400 }}
      gl={{ antialias: true, alpha: true }}
      onPointerMissed={() => onSelect(null)}
      aria-label='Bot City office'
    >
      <ambientLight intensity={1.1} />
      <hemisphereLight args={['#fff7ed', '#475569', 0.9]} />
      <directionalLight position={[10, 18, 12]} intensity={1.6} />

      <Room layout={layout} />
      <TeamStrips layout={layout} />
      <Engine at={layout.engine} online={engineOnline} />

      <Suspense fallback={null}>
        {layout.desks.map(desk => (
          <Workstation key={desk.slug} desk={desk} state={deskStates.get(desk.slug) ?? null} />
        ))}
        {layout.decor.map((decor, i) => (
          <Decor key={`${decor.kind}-${i}`} decor={decor} review={layout.review} />
        ))}
      </Suspense>

      <Sign at={layout.review} text='Your desk' tone='#f59e0b' height={1.35} />
      <Sign at={layout.help} text='Help desk' tone='#ef4444' height={1.35} />
      <Sign at={layout.lounge} text='Lounge' tone='#94a3b8' height={0.9} />
      <Sign
        at={layout.engine}
        text={`Hermes · ${engineOnline ? 'online' : 'offline'}`}
        tone={engineOnline ? '#22c55e' : '#ef4444'}
        height={2.35}
      />

      {layout.placements.map(placement => {
        const agent = agents.get(placement.slug)

        if (!agent) return null

        return (
          <Character
            key={placement.slug}
            agent={agent}
            placement={placement}
            layout={layout}
            shirt={teamColors[placement.roomIndex % teamColors.length]}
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
        minPolarAngle={0.5}
        maxPolarAngle={1.1}
        minAzimuthAngle={-0.2}
        maxAzimuthAngle={Math.PI / 2 + 0.2}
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
