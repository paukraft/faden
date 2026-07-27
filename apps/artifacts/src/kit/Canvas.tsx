import { useEffect, useRef } from "react"
import { cn } from "@workspace/ui/lib/utils"

/**
 * Design-system colours resolved to values a canvas can actually use.
 *
 * `chart1`–`chart5` are the palette to reach for when drawing several series;
 * they are the same ones the app's charts use, so an artifact and a dashboard
 * agree on what "series two" looks like.
 */
export interface Palette {
  background: string
  card: string
  foreground: string
  muted: string
  border: string
  primary: string
  chart1: string
  chart2: string
  chart3: string
  chart4: string
  chart5: string
}

const TOKENS: Record<keyof Palette, string> = {
  background: "--background",
  card: "--card",
  foreground: "--foreground",
  muted: "--muted-foreground",
  border: "--border",
  primary: "--primary",
  chart1: "--chart-1",
  chart2: "--chart-2",
  chart3: "--chart-3",
  chart4: "--chart-4",
  chart5: "--chart-5",
}

/**
 * Reads the theme custom properties into plain colour strings.
 *
 * Canvas needs this: `ctx.strokeStyle = "var(--border)"` silently does nothing,
 * because the 2D context does not resolve CSS custom properties. Every artifact
 * would otherwise hit the same trap and draw in whatever colour was set last.
 */
export function readPalette(element: Element): Palette {
  const style = getComputedStyle(element)
  const out = {} as Palette
  for (const [key, token] of Object.entries(TOKENS)) {
    out[key as keyof Palette] = style.getPropertyValue(token).trim() || "#888"
  }
  return out
}

/**
 * The palette entries a legend is allowed to name.
 *
 * Spelled out rather than composed, because Tailwind reads class names out of
 * the source and would never see `bg-${token}`.
 */
const SWATCH: Record<string, string> = {
  chart1: "bg-chart-1",
  chart2: "bg-chart-2",
  chart3: "bg-chart-3",
  foreground: "bg-foreground",
  muted: "bg-muted-foreground",
}

export interface LegendItem {
  swatch: keyof typeof SWATCH
  label: string
}

export interface CanvasProps {
  width?: number
  height?: number
  /**
   * What the colours in the drawing mean. Rendered as real text over the
   * canvas rather than painted into it, so it takes the app's type and stays
   * selectable and legible at any device pixel ratio.
   */
  legend?: LegendItem[]
  /**
   * Called each frame with a cleared, DPR-scaled context, the size in CSS
   * pixels, the clock, and the resolved theme palette.
   */
  draw: (
    ctx: CanvasRenderingContext2D,
    size: { w: number; h: number },
    clock: Clock,
    palette: Palette
  ) => void
  running?: boolean
  className?: string
}

/**
 * Both readings of time a figure can want, because the choice between them is
 * the difference between a simulation and a lookup table.
 *
 * Anything the learner can steer has to be *integrated* — advanced by `delta`
 * every frame — never evaluated from `elapsed`. Position computed as
 * `rate × elapsed` is a claim about where the object has been for the whole run,
 * so nudging the rate slider rewrites its history and the object jumps, often
 * backwards. Advancing by `rate × delta` changes only what happens next, which
 * is the thing the slider is supposed to mean.
 *
 * `elapsed` is for what genuinely is a function of clock time and nothing the
 * learner controls: a pulse, a blink, a fixed-period sweep.
 */
export interface Clock {
  /** Seconds since the figure mounted. */
  elapsed: number
  /**
   * Seconds since the previous frame, clamped. A backgrounded tab resumes with
   * an enormous gap otherwise, and every integrator built on it teleports.
   */
  delta: number
}

/**
 * A canvas that is already correct: device-pixel-ratio scaled so it is not
 * blurry on a retina display, resized with its container, cleared before each
 * frame, and handed colours that work. `draw` can ignore all of it.
 */
export function Canvas({
  width,
  height = 260,
  legend,
  draw,
  running = true,
  className,
}: CanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  const drawRef = useRef(draw)
  drawRef.current = draw

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    let handle = 0
    let start: number | null = null
    let previous: number | null = null
    let palette = readPalette(canvas)

    // `clientWidth` includes the parent's padding, which in a narrow panel is
    // enough to push the canvas past its container and add a scrollbar.
    const available = () => {
      const parent = canvas.parentElement
      if (!parent) return 600
      const { paddingLeft, paddingRight } = getComputedStyle(parent)
      return (
        parent.clientWidth -
        Number.parseFloat(paddingLeft) -
        Number.parseFloat(paddingRight)
      )
    }

    const resize = () => {
      const dpr = window.devicePixelRatio || 1
      const w = width ?? available()
      canvas.style.width = `${w}px`
      canvas.style.height = `${height}px`
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      return { w, h: height }
    }

    let size = resize()
    const observer = new ResizeObserver(() => {
      size = resize()
    })
    if (canvas.parentElement) observer.observe(canvas.parentElement)

    // Follow the app's theme toggle, which swaps the `dark` class.
    const themeWatcher = new MutationObserver(() => {
      palette = readPalette(canvas)
    })
    themeWatcher.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    })

    const tick = (now: number) => {
      start ??= now
      // Capped at ~three frames: a tab that was in the background for a minute
      // would otherwise hand every integrator one enormous step.
      const delta =
        previous === null ? 0 : Math.min((now - previous) / 1000, 0.05)
      previous = now

      ctx.clearRect(0, 0, size.w, size.h)
      drawRef.current(
        ctx,
        size,
        { elapsed: (now - start) / 1000, delta },
        palette
      )
      if (running) handle = requestAnimationFrame(tick)
    }
    handle = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(handle)
      observer.disconnect()
      themeWatcher.disconnect()
    }
  }, [width, height, running])

  return (
    <div className="relative">
      <canvas
        ref={ref}
        className={cn("block w-full rounded-lg border bg-card", className)}
      />

      {legend?.length ? (
        // The tinted backing is invisible on a figure that draws on the card's
        // own surface, and is the only thing keeping the labels readable on one
        // that fills the frame edge to edge.
        <div className="pointer-events-none absolute top-2 left-2 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-card/80 px-1.5 py-1 backdrop-blur-sm">
          {legend.map((item) => (
            <span
              key={item.label}
              className="flex items-center gap-1.5 text-[11px] leading-none text-muted-foreground"
            >
              <span
                className={cn("size-2 shrink-0 rounded-[2px]", SWATCH[item.swatch])}
              />
              {item.label}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  )
}
