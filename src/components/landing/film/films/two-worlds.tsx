'use client'

import type { ReactNode } from 'react'

import { ArrowDown } from 'lucide-react'

import { Camera, type Act, type Rect } from '@/components/stageshow/kit'
import type { Mood, Who } from '@/components/landing/film/cast'
import type { Cue, FilmDef } from '@/components/landing/film/film-stage'
import { Ink } from '@/components/landing/film/ink'
import { LaneMap } from '@/components/landing/film/lane-map'
import { laneNamed, lanesOf, stepNamed } from '@/components/landing/film/lanes'
import { Marker } from '@/components/landing/film/marker'
import { ln, rr } from '@/components/landing/film/sketch'
import { DeskBack, DeskFront, type DeskWords } from '@/components/landing/film/films/ink-desk'
import { MOVE, each, scriptFor } from '@/components/landing/film/films/script'
import { BAND_SPOTS, FLOOR, STAGE, TalkBand, type Actor, type Spot } from '@/components/landing/film/talk-band'
import { holdFor, type Line } from '@/components/landing/film/talk'

/**
 * A Two Worlds film from its story alone (docs/plans/2026-11-10-two-worlds-films.md):
 * the desk before, the talk, four app cards and the beats that fill them in.
 * Films 12 onwards are written this way. The five parts, the camera, the band
 * and the marker are the same as films 2 to 11, which keep their own scripts.
 */

/** One line of the build, and what the build shows while it is said. */
export type Beat = {

  /** The line, by index. */
  say: number

  /** Move in on this lane of the map first, by its title, and light these steps in turn. */
  lane?: string
  steps?: string[]

  /** Then back to the apps, moved in on this card. */
  card?: string

  /** What the cards now show. A flag stays on for the rest of the film. */
  show?: string[]

  /** The pen's mark, on a target of the card in view. */
  mark?: { shape: 'loop' | 'under'; on: string }
}

export type Story = {
  slug: string
  title: string
  lines: readonly Line[]

  /** Who explains, on the left, and who asks, on the right. */
  guide: Who
  guest: Who
  desk: DeskWords

  /** The before, in one sentence, for the reduced-motion text. */
  before: string

  /** The chapters' names: before, the arrival, the build, the other path, the result. */
  chips: readonly [string, string, string, string, string]

  /** What the arrival (line 2) puts on the cards. */
  arrives: string[]
  build: readonly Beat[]
  others: readonly Beat[]

  /** The film's four app cards, drawn from the flags that are on. */
  cards: (on: (flag: string) => boolean) => ReactNode
  cta: string
}

type Place = 'desk' | 'band' | 'end'

const SPOTS: Record<Place, { guide: Spot; guest: Spot }> = {
  desk: { guide: { x: 250, y: 404, w: 250 }, guest: { x: 790, y: FLOOR - 2, w: 240 } },
  band: { guide: BAND_SPOTS.left, guest: BAND_SPOTS.right },
  end: { guide: { x: 320, y: FLOOR - 2, w: 240 }, guest: { x: 650, y: FLOOR - 2, w: 240 } }
}

export type S = {
  world: 'ink' | 'build'
  place: Place
  settle: boolean
  guideMood: Mood
  guestMood: Mood
  guest: boolean
  pile: number
  at: number
  view: 'apps' | 'map'
  focus: Rect | null
  lane: number
  step: number
  on: readonly string[]
  mark: 'none' | 'loop' | 'under'
  markAt: Rect | null
  cta: boolean
}

const BLANK: S = {
  world: 'ink',
  place: 'desk',
  settle: false,
  guideMood: 'normal',
  guestMood: 'normal',
  guest: false,
  pile: 0,
  at: -1,
  view: 'apps',
  focus: null,
  lane: 0,
  step: -1,
  on: [],
  mark: 'none',
  markAt: null,
  cta: false
}

/** A step's light on the map, and the pause before the pen marks a card. */
const STEP = 420
const PEN = 300

/** The case, drawn small: a page with a folded corner, riding the lit lane. */
const TOKEN = (
  <svg className='fa-token' viewBox='0 0 26 15'>
    <Ink className='fa-token__pill' pts={rr(1, 1, 24, 14, 7)} seed={61} amp={0.5} passes={1} />
    <Ink className='fa-token__doc' pts={rr(9, 3, 8, 9.5, 1)} seed={63} amp={0.3} passes={1} />
    <Ink className='fa-token__tape' pts={ln(10.5, 6.5, 15.5, 6.5)} seed={64} amp={0.2} closed={false} passes={1} />
  </svg>
)

export function filmOf(story: Story): FilmDef<S> {
  const { lines, desk } = story
  const LANES = lanesOf(story.slug)
  const { say, rest, toLane, toApps, wordsOf } = scriptFor<S>(lines)

  const lastBuild = story.build.at(-1)!.say
  const lastOther = story.others.at(-1)!.say
  const flagsOf = (beats: readonly Beat[]) => beats.flatMap(b => b.show ?? [])

  // Every lane and step a story names is looked up here, so a wrong name fails at once, not mid-film
  const placed = (b: Beat) => {
    if (!b.lane) return null

    const lane = laneNamed(LANES, b.lane)

    return { n: lane.n, steps: (b.steps ?? []).map(name => stepNamed(lane, name)) }
  }

  const beatsOf = (beats: readonly Beat[]) => beats.map(b => ({ ...b, at: placed(b) }))
  const build = beatsOf(story.build)
  const others = beatsOf(story.others)

  /** The time a beat spends moving, before its line's own hold is up. */
  const usedBy = (b: (typeof build)[number]) =>
    (b.at ? MOVE + Math.max(0, b.at.steps.length - 1) * STEP : 0) + (b.card ? MOVE : 0) + (b.mark ? PEN : 0)

  const msOf = (beats: typeof build) =>
    beats.reduce((sum, b) => sum + usedBy(b) + Math.max(400, holdFor(lines[b.say]!) - usedBy(b)), MOVE)

  const holds = (from: number, to: number) => lines.slice(from, to + 1).reduce((sum, l) => sum + holdFor(l), 0)

  const play = async (a: Act<S>, cue: Cue, beats: typeof build, start: readonly string[]) => {
    let on = start

    for (const b of beats) {
      a.put({ at: b.say, mark: 'none' })

      if (b.at) {
        const [first = -1] = b.at.steps

        await toLane(a, cue, b.at.n, { step: first })

        for (const next of b.at.steps.slice(1)) {
          a.put({ step: next })
          await cue.wait(STEP)
        }
      }

      on = [...on, ...(b.show ?? [])]

      if (b.card) await toApps(a, cue, { on }, b.card)
      else a.put({ on })

      if (b.mark) {
        await cue.wait(PEN)
        a.put({ mark: b.mark.shape, markAt: a.rect(b.mark.on) })
      }

      await cue.wait(rest(b.say, usedBy(b)))
    }

    await toApps(a, cue, { at: -1, mark: 'none' })
  }

  /** The last lane and step a run of beats lights, for the parts' stills. */
  const endOf = (beats: typeof build) => {
    const last = beats.filter(b => b.at).at(-1)?.at

    return last ? { lane: last.n, step: last.steps.at(-1) ?? -1 } : { lane: 0, step: -1 }
  }

  const P2: S = { ...BLANK, guideMood: 'puzzled', guestMood: 'puzzled', guest: true, pile: desk.rows.length }

  const P3: S = {
    ...P2,
    world: 'build',
    place: 'band',
    guideMood: 'normal',
    guestMood: 'normal',
    on: story.arrives
  }

  const P4: S = { ...P3, on: [...P3.on, ...flagsOf(story.build)] }
  const P5: S = { ...P4, on: [...P4.on, ...flagsOf(story.others)] }
  const [impact, close] = [lastOther + 1, lastOther + 2]

  return {
    title: story.title,
    size: { width: STAGE.w, height: STAGE.h },
    parts: [
      {
        chip: story.chips[0],
        start: BLANK,
        still: P2,
        words: [story.before, ...wordsOf(0, 1)],
        ms: 3240 + holds(0, 1),
        run: async (a, cue) => {
          await cue.wait(500)
          await each(cue, desk.rows.length, 380, i => a.put({ pile: i + 1 }))
          await cue.wait(500)
          a.put({ guest: true })
          await cue.wait(1100)
          await say(a, cue, 0, { guestMood: 'puzzled' })
          await say(a, cue, 1, { guideMood: 'puzzled' })
        }
      },
      {
        chip: story.chips[1],
        start: P2,
        still: P3,
        words: wordsOf(2, 2),
        ms: 1500 + holds(2, 2),
        run: async (a, cue) => {
          a.put({ at: -1 })
          a.mark('settle')
          a.put({ settle: true })
          await cue.wait(300)
          a.put({ world: 'build', place: 'band', guideMood: 'normal', guestMood: 'normal' })
          await cue.wait(1200)
          a.put({ settle: false })
          a.mark('arrives')
          await say(a, cue, 2, { guideMood: 'happy', on: story.arrives }, 900)
          a.put({ guideMood: 'normal' })
          await cue.wait(rest(2, 900))
        }
      },
      {
        chip: story.chips[2],
        start: P3,
        still: { ...P4, ...endOf(build) },
        words: wordsOf(3, lastBuild),
        ms: msOf(build),
        run: (a, cue) => play(a, cue, build, P3.on)
      },
      {
        chip: story.chips[3],
        start: P4,
        still: { ...P5, ...endOf(others) },
        words: wordsOf(lastBuild + 1, lastOther),
        ms: msOf(others),
        run: (a, cue) => play(a, cue, others, P4.on)
      },
      {
        chip: story.chips[4],
        start: P5,
        still: { ...P5, world: 'ink', place: 'end', guideMood: 'happy', guestMood: 'happy', cta: true },
        words: wordsOf(impact, close),
        ms: 2600 + holds(impact, close),
        run: async (a, cue) => {
          a.mark('end')
          a.put({ at: -1, world: 'ink', place: 'end', focus: null, lane: 0, step: -1 })
          await cue.wait(1300)
          await say(a, cue, impact, { guideMood: 'happy', guestMood: 'happy' })
          await say(a, cue, close, { cta: true })
          await cue.wait(1300)
        }
      }
    ],
    render: s => {
      const spots = SPOTS[s.place]

      const actors: Actor[] = [
        { who: story.guide, spot: spots.guide, mood: s.guideMood },
        { who: story.guest, spot: spots.guest, mood: s.guestMood, out: !s.guest }
      ]

      return (
        <div className='fa fa-four fg' data-view={s.view} data-world={s.world}>
          <div className='fa-world'>
            <div className='fa-fit'>
              <Camera focus={s.focus} max={2.2} pad={20} duration={MOVE}>
                <div className='fa-apps'>
                  <div className='fa-plate' />
                  {story.cards(flag => s.on.includes(flag))}
                </div>
                <div className='fa-map'>
                  <div className='fa-plate' />
                  <LaneMap lanes={LANES} lit={s.lane} step={s.step} token={TOKEN} />
                </div>
              </Camera>
            </div>
          </div>

          <TalkBand
            world={s.world}
            actors={actors}
            lines={lines}
            at={s.at}
            back={
              <div className='fa-desk' data-on={s.place === 'desk' || undefined}>
                <DeskBack words={desk} rows={s.pile} still={s.settle} />
              </div>
            }
            front={
              <div className='fa-desk' data-on={s.place === 'desk' || undefined}>
                <DeskFront words={desk} still={s.settle} />
              </div>
            }
          />

          <Marker
            shape={s.mark === 'under' ? 'under' : 'loop'}
            at={s.markAt}
            on={s.mark !== 'none' && s.world === 'build'}
          />

          <p className='fa-cta' data-on={s.cta || undefined}>
            {story.cta}
            <ArrowDown size={16} absoluteStrokeWidth strokeWidth={1.75} aria-hidden='true' />
          </p>
        </div>
      )
    }
  }
}

/** A letter badge for a tool with no logo file, as the process maps draw it. */
export function LetterMark({ letter, color }: { letter: string; color: string }) {
  return (
    <svg viewBox='0 0 24 24' width={18} height={18} aria-hidden='true'>
      <circle cx='12' cy='12' r='11' fill={color} />
      <text x='12' y='16.6' fontSize='13' fontWeight='700' textAnchor='middle' fill='#fff'>
        {letter}
      </text>
    </svg>
  )
}
