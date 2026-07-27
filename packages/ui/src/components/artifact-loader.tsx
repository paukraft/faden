import { useEffect, useRef } from "react"

import { cn } from "@workspace/ui/lib/utils"

/**
 * A real two-body orbit, used as the loading state for an artifact.
 *
 * Not a spinner dressed up: the body obeys Kepler's second law, so it visibly
 * hurries through periapsis and loiters at apoapsis, and the tail bunches up
 * and stretches out with it. A tutor that teaches orbits in lesson 4 may as
 * well be running one while you wait.
 *
 * Everything is coloured by CSS classes rather than resolved values, so it
 * follows the theme with no palette plumbing and no repaint on a theme flip.
 */

/** Eccentricity. High enough that the speed-up at periapsis is unmistakable. */
const E = 0.55
/** Semi-latus rectum and semi-minor axis for a unit semi-major axis. */
const SEMI_LATUS = 1 - E * E
const SEMI_MINOR = Math.sqrt(1 - E * E)

const PERIOD = 3.2
/**
 * Specific angular momentum. Kepler's second law is `r²·dθ/dt = L`, and equal
 * areas in equal times fixes `L` from the ellipse's area: `L = 2πab / T`.
 */
const ANGULAR_MOMENTUM = (2 * Math.PI * SEMI_MINOR) / PERIOD

const SCALE = 95
const FOCUS_X = 152
const FOCUS_Y = 85

/** Ghosts behind the body, sampled at a fixed time step so the tail is physical. */
const TAIL = 6
const TAIL_STEP = 0.045

const radius = (theta: number) => SEMI_LATUS / (1 + E * Math.cos(theta))

function point(theta: number) {
  const r = radius(theta)
  return {
    x: FOCUS_X + r * Math.cos(theta) * SCALE,
    y: FOCUS_Y + r * Math.sin(theta) * SCALE,
  }
}

/** Walks time backwards from `theta`, one tail sample per step. */
function trail(theta: number) {
  const points = []
  let walked = theta

  for (let index = 0; index < TAIL; index += 1) {
    const r = radius(walked)
    walked -= (ANGULAR_MOMENTUM / (r * r)) * TAIL_STEP
    points.push(point(walked))
  }

  return points
}

/** Rendered before the loop starts, and the whole thing under reduced motion. */
const START = point(0)
const START_TRAIL = trail(0)

export function ArtifactLoader({ className }: { className?: string }) {
  const bodyRef = useRef<SVGCircleElement>(null)
  const tailRefs = useRef<Array<SVGCircleElement | null>>([])

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return

    let frame = 0
    let previous = 0
    let theta = 0

    const place = (node: SVGCircleElement | null, at: number) => {
      if (!node) return
      const { x, y } = point(at)
      node.setAttribute("cx", String(x))
      node.setAttribute("cy", String(y))
    }

    const tick = (now: number) => {
      // Clamped so a backgrounded tab does not resume with one enormous step.
      const elapsed = previous ? Math.min((now - previous) / 1000, 0.05) : 0
      previous = now

      const r = radius(theta)
      theta += (ANGULAR_MOMENTUM / (r * r)) * elapsed

      place(bodyRef.current, theta)
      trail(theta).forEach(({ x, y }, index) => {
        const node = tailRefs.current[index]
        if (!node) return
        node.setAttribute("cx", String(x))
        node.setAttribute("cy", String(y))
      })

      frame = requestAnimationFrame(tick)
    }

    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [])

  return (
    <div
      role="status"
      className={cn(
        "flex h-full flex-col items-center justify-center gap-6 p-6",
        className
      )}
    >
      <svg
        viewBox="0 0 200 170"
        aria-hidden
        className="w-full max-w-[14rem] overflow-visible"
      >
        {/* the path itself — centre of the ellipse is offset from the focus by c */}
        <ellipse
          cx={FOCUS_X - E * SCALE}
          cy={FOCUS_Y}
          rx={SCALE}
          ry={SEMI_MINOR * SCALE}
          className="fill-none stroke-current opacity-[0.14]"
          strokeWidth={1}
          strokeDasharray="3 5"
        />

        <circle
          cx={FOCUS_X}
          cy={FOCUS_Y}
          r={9}
          className="fill-current opacity-[0.06]"
        />
        <circle
          cx={FOCUS_X}
          cy={FOCUS_Y}
          r={3.5}
          className="fill-current opacity-40"
        />

        {START_TRAIL.map((start, index) => (
          <circle
            key={index}
            ref={(node) => {
              tailRefs.current[index] = node
            }}
            cx={start.x}
            cy={start.y}
            r={3.4 - index * 0.42}
            className="fill-primary"
            opacity={0.42 - index * 0.06}
          />
        ))}

        <circle
          ref={bodyRef}
          cx={START.x}
          cy={START.y}
          r={4.5}
          className="fill-primary"
        />
      </svg>

      {/* the orbit says "something is happening", this says what — and the
          sweep keeps it alive without adding a second spinning thing.
          data-text must stay in sync with the visible string. */}
      <span
        className="t-shimmer text-xs font-medium"
        data-text="Loading artifact"
      >
        Loading artifact
      </span>
    </div>
  )
}
