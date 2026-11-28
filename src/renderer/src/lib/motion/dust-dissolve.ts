const DUST_DURATION_MS = 340
const MAX_PARTICLES = 56
const MIN_PARTICLES = 24
const PADDING_PX = 28

type DustParticle = {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  alpha: number
  color: string
  delay: number
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function resolvePalette(element: HTMLElement): [string, string] {
  const style = window.getComputedStyle(element)
  const fg = style.color || 'rgba(148, 163, 184, 0.9)'
  const border = style.borderColor
  const secondary =
    border && border !== 'rgba(0, 0, 0, 0)' && border !== 'transparent' ? border : fg
  return [fg, secondary]
}

/** Spawns a short non-blocking canvas dust burst over an element's rect right as it is removed. */
export function spawnDustDissolve(element: HTMLElement | null): void {
  if (
    !element ||
    typeof document === 'undefined' ||
    typeof window === 'undefined' ||
    typeof requestAnimationFrame !== 'function' ||
    prefersReducedMotion()
  ) {
    return
  }

  const rect = element.getBoundingClientRect()
  if (rect.width < 4 || rect.height < 4) {
    return
  }

  const canvas = document.createElement('canvas')
  let ctx: CanvasRenderingContext2D | null = null
  try {
    ctx = canvas.getContext('2d')
  } catch {
    return
  }
  if (!ctx) {
    return
  }

  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const width = Math.ceil(rect.width + PADDING_PX * 2)
  const height = Math.ceil(rect.height + PADDING_PX * 2)
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  canvas.setAttribute('aria-hidden', 'true')
  Object.assign(canvas.style, {
    position: 'fixed',
    left: `${Math.round(rect.left - PADDING_PX)}px`,
    top: `${Math.round(rect.top - PADDING_PX)}px`,
    width: `${width}px`,
    height: `${height}px`,
    pointerEvents: 'none',
    zIndex: '60'
  })

  const [primaryColor, secondaryColor] = resolvePalette(element)
  const areaCount = Math.round((rect.width * rect.height) / 140)
  const count = Math.max(MIN_PARTICLES, Math.min(MAX_PARTICLES, areaCount))
  const particles: DustParticle[] = []

  for (let i = 0; i < count; i += 1) {
    const rx = Math.random()
    const ry = Math.random()
    particles.push({
      x: PADDING_PX + rx * rect.width,
      y: PADDING_PX + ry * rect.height,
      vx: 14 + Math.random() * 42 + rx * 14,
      vy: -8 - Math.random() * 24 + (ry - 0.5) * 14,
      size: 1.4 + Math.random() * 2,
      alpha: 0.45 + Math.random() * 0.4,
      color: i % 3 === 0 ? secondaryColor : primaryColor,
      delay: rx * 0.22
    })
  }

  document.body.appendChild(canvas)
  ctx.scale(dpr, dpr)
  const startedAt = performance.now()
  const context = ctx

  const step = (now: number): void => {
    const elapsed = (now - startedAt) / DUST_DURATION_MS
    if (elapsed >= 1) {
      canvas.remove()
      return
    }

    context.clearRect(0, 0, width, height)
    for (const p of particles) {
      const t = Math.max(0, Math.min(1, (elapsed - p.delay) / (1 - p.delay)))
      if (t <= 0 || t >= 1) {
        continue
      }
      const ease = 1 - (1 - t) * (1 - t)
      const px = p.x + p.vx * ease
      const py = p.y + p.vy * ease
      const radius = Math.max(0.4, p.size * (1 - t * 0.55))
      context.globalAlpha = p.alpha * (1 - t)
      context.fillStyle = p.color
      context.beginPath()
      context.arc(px, py, radius, 0, Math.PI * 2)
      context.fill()
    }
    requestAnimationFrame(step)
  }

  requestAnimationFrame(step)
}
