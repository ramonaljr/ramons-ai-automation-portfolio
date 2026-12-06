export const EXPO = 'cubic-bezier(.16, 1, .3, 1)'

let cachedSpring: string | null = null

export function getSpringCurve(): string {
  if (cachedSpring) return cachedSpring

  const k = 170
  const c = 19
  const m = 1
  const dt = 1 / 120
  let x = 0
  let v = 0
  let t = 0
  const pts: number[] = []

  while (t < 1.4) {
    const a = (-k * (x - 1) - c * v) / m

    v += a * dt
    x += v * dt
    t += dt
    pts.push(x)
  }

  const step = Math.ceil(pts.length / 48)
  const sampled = pts.filter((_, i) => i % step === 0).map(n => +n.toFixed(4))

  sampled[sampled.length - 1] = 1
  const str = `linear(0, ${sampled.join(', ')})`

  cachedSpring =
    typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('transition-timing-function', str)
      ? str
      : EXPO

  return cachedSpring
}

export function riseElement(el: HTMLElement, delaySec: number, distPx = 18, blur = true): void {
  if (typeof el.animate !== 'function') return

  const delay = Math.max(0, delaySec) * 1000

  el.animate(
    blur === false
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [
          { opacity: 0, filter: 'blur(6px)' },
          { opacity: 1, filter: 'blur(0px)' }
        ],
    { duration: 700, delay, easing: EXPO, fill: 'backwards' }
  )
  el.animate([{ transform: `translateY(${distPx}px)` }, { transform: 'none' }], {
    duration: 1100,
    delay,
    easing: getSpringCurve(),
    fill: 'backwards'
  })
}

export function runSweep(el: HTMLElement | null): void {
  if (!el || typeof el.animate !== 'function') return

  el.animate(
    [
      { transform: 'scaleX(0)', opacity: 1 },
      { transform: 'scaleX(1)', opacity: 1, offset: 0.8 },
      { transform: 'scaleX(1)', opacity: 0 }
    ],
    { duration: 900, easing: EXPO }
  )
}
