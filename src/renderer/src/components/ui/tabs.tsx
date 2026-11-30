'use client'

import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import * as TabsPrimitive from 'radix-ui/tabs'

import { cn } from '@/lib/class-names'

function Tabs({
  className,
  orientation = 'horizontal',
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      orientation={orientation}
      className={cn('group/tabs flex gap-2 data-[orientation=horizontal]:flex-col', className)}
      {...props}
    />
  )
}

const tabsListVariants = cva(
  'group/tabs-list relative inline-flex w-fit items-center justify-center rounded-lg p-[3px] text-muted-foreground group-data-[orientation=vertical]/tabs:h-fit group-data-[orientation=vertical]/tabs:flex-col data-[variant=line]:rounded-none',
  {
    variants: {
      variant: {
        default: 'bg-muted',
        line: 'gap-1 bg-transparent'
      },
      size: {
        default: 'group-data-[orientation=horizontal]/tabs:h-9',
        sm: 'group-data-[orientation=horizontal]/tabs:h-7',
        // A small segmented switcher: 24px segments in a 2px track.
        segmented: 'p-0.5 group-data-[orientation=horizontal]/tabs:h-7'
      }
    },
    defaultVariants: {
      variant: 'default',
      size: 'default'
    }
  }
)

type SpringEdge = { pos: number; vel: number }

const LEAD_STIFFNESS = 540
const LEAD_DAMPING = 38
const TRAIL_STIFFNESS = 210
const TRAIL_DAMPING = 24
const SETTLE_EPSILON = 0.35

function assignForwardedRef<T>(ref: React.Ref<T> | undefined, node: T | null): void {
  if (typeof ref === 'function') {
    ref(node)
  } else if (ref) {
    ref.current = node
  }
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function stepSpring(
  edge: SpringEdge,
  target: number,
  stiffness: number,
  damping: number,
  dt: number
): void {
  const force = (target - edge.pos) * stiffness - edge.vel * damping
  edge.vel += force * dt
  edge.pos += edge.vel * dt
}

function TabsList({
  className,
  variant = 'default',
  size = 'default',
  children,
  ref,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> & VariantProps<typeof tabsListVariants>) {
  const listRef = React.useRef<HTMLDivElement | null>(null)
  const indicatorRef = React.useRef<HTMLSpanElement | null>(null)
  const [indicatorReady, setIndicatorReady] = React.useState(false)

  const setMergedRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      listRef.current = node
      assignForwardedRef(ref, node)
    },
    [ref]
  )

  React.useEffect(() => {
    const list = listRef.current
    if (!list || typeof MutationObserver === 'undefined') {
      return
    }
    const isVertical = () =>
      list.closest('[data-orientation]')?.getAttribute('data-orientation') === 'vertical'

    const leftEdge: SpringEdge = { pos: 0, vel: 0 }
    const rightEdge: SpringEdge = { pos: 0, vel: 0 }
    let targetLeft = 0
    let targetRight = 0
    let initialized = false
    let rafId: number | null = null
    let lastTime = 0

    const paint = (left: number, right: number): void => {
      const indicator = indicatorRef.current
      if (!indicator) {
        return
      }
      const width = Math.max(0, right - left)
      indicator.style.transform = `translate3d(${left}px, 0, 0)`
      indicator.style.width = `${width}px`
    }

    const cancelFrame = (): void => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
    }

    const animate = (now: number): void => {
      const dt = Math.min(0.032, Math.max(0.004, (now - lastTime) / 1000))
      lastTime = now
      const movingRight = targetLeft >= leftEdge.pos
      stepSpring(
        leftEdge,
        targetLeft,
        movingRight ? TRAIL_STIFFNESS : LEAD_STIFFNESS,
        movingRight ? TRAIL_DAMPING : LEAD_DAMPING,
        dt
      )
      stepSpring(
        rightEdge,
        targetRight,
        movingRight ? LEAD_STIFFNESS : TRAIL_STIFFNESS,
        movingRight ? LEAD_DAMPING : TRAIL_DAMPING,
        dt
      )
      paint(leftEdge.pos, rightEdge.pos)

      const settled =
        Math.abs(leftEdge.pos - targetLeft) < SETTLE_EPSILON &&
        Math.abs(rightEdge.pos - targetRight) < SETTLE_EPSILON &&
        Math.abs(leftEdge.vel) < 0.8 &&
        Math.abs(rightEdge.vel) < 0.8
      if (settled) {
        leftEdge.pos = targetLeft
        rightEdge.pos = targetRight
        leftEdge.vel = 0
        rightEdge.vel = 0
        paint(targetLeft, targetRight)
        rafId = null
        return
      }
      rafId = requestAnimationFrame(animate)
    }

    const syncActive = (snap: boolean): void => {
      if (isVertical()) {
        cancelFrame()
        setIndicatorReady(false)
        return
      }
      const active = list.querySelector<HTMLElement>(
        '[data-slot="tabs-trigger"][data-state="active"]'
      )
      if (!active || active.offsetWidth === 0) {
        cancelFrame()
        setIndicatorReady(false)
        return
      }
      const nextLeft = active.offsetLeft
      const nextRight = active.offsetLeft + active.offsetWidth
      targetLeft = nextLeft
      targetRight = nextRight

      if (
        !initialized ||
        snap ||
        prefersReducedMotion() ||
        typeof requestAnimationFrame !== 'function'
      ) {
        cancelFrame()
        initialized = true
        leftEdge.pos = nextLeft
        rightEdge.pos = nextRight
        leftEdge.vel = 0
        rightEdge.vel = 0
        paint(nextLeft, nextRight)
        setIndicatorReady(true)
        return
      }

      setIndicatorReady(true)
      if (rafId === null) {
        lastTime = performance.now()
        rafId = requestAnimationFrame(animate)
      }
    }

    syncActive(true)
    const mutationObserver = new MutationObserver(() => syncActive(false))
    mutationObserver.observe(list, {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-state'],
      childList: true
    })
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => syncActive(true)) : null
    resizeObserver?.observe(list)
    return () => {
      cancelFrame()
      mutationObserver.disconnect()
      resizeObserver?.disconnect()
    }
  }, [variant, size])

  return (
    <TabsPrimitive.List
      ref={setMergedRef}
      data-slot="tabs-list"
      data-variant={variant}
      data-size={size}
      data-indicator-ready={indicatorReady ? 'true' : undefined}
      className={cn(tabsListVariants({ variant, size }), className)}
      {...props}
    >
      <span
        ref={indicatorRef}
        aria-hidden="true"
        data-slot="tabs-indicator"
        className={cn(
          'pointer-events-none absolute left-0 will-change-transform',
          !indicatorReady && 'opacity-0',
          variant === 'line'
            ? '-bottom-px h-0.5 rounded-full bg-foreground'
            : 'inset-y-[3px] rounded-md border border-transparent bg-background shadow-sm dark:border-input dark:bg-input/30'
        )}
      />
      {children}
    </TabsPrimitive.List>
  )
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "relative z-[1] inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-sm font-medium whitespace-nowrap text-foreground/60 transition-colors group-data-[orientation=vertical]/tabs:w-full group-data-[orientation=vertical]/tabs:justify-start hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 group-data-[variant=default]/tabs-list:data-[state=active]:shadow-sm group-data-[variant=line]/tabs-list:data-[state=active]:shadow-none dark:text-muted-foreground dark:hover:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        'group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-[state=active]:bg-transparent dark:group-data-[variant=line]/tabs-list:data-[state=active]:border-transparent dark:group-data-[variant=line]/tabs-list:data-[state=active]:bg-transparent',
        'group-data-[size=sm]/tabs-list:gap-1 group-data-[size=sm]/tabs-list:text-xs',
        'group-data-[size=segmented]/tabs-list:h-6 group-data-[size=segmented]/tabs-list:text-xs',
        'data-[state=active]:bg-background data-[state=active]:text-foreground dark:data-[state=active]:border-input dark:data-[state=active]:bg-input/30 dark:data-[state=active]:text-foreground',
        'group-data-[indicator-ready=true]/tabs-list:data-[state=active]:border-transparent group-data-[indicator-ready=true]/tabs-list:data-[state=active]:bg-transparent group-data-[indicator-ready=true]/tabs-list:data-[state=active]:shadow-none dark:group-data-[indicator-ready=true]/tabs-list:data-[state=active]:border-transparent dark:group-data-[indicator-ready=true]/tabs-list:data-[state=active]:bg-transparent',
        'after:absolute after:bg-foreground after:opacity-0 after:transition-opacity group-data-[orientation=horizontal]/tabs:after:inset-x-0 group-data-[orientation=horizontal]/tabs:after:bottom-[-5px] group-data-[orientation=horizontal]/tabs:after:h-0.5 group-data-[orientation=vertical]/tabs:after:inset-y-0 group-data-[orientation=vertical]/tabs:after:-right-1 group-data-[orientation=vertical]/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-[state=active]:after:opacity-100 group-data-[indicator-ready=true]/tabs-list:data-[state=active]:after:opacity-0',
        className
      )}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn('flex-1 outline-none', className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }
