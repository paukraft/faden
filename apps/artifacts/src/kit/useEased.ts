import { useEffect, useRef, useState } from "react"

/** The app's own sense of "a moment", in milliseconds. */
const SETTLE = 260

/**
 * How much of the settle time the value spends closing each successive half of
 * the gap. A fifth of it leaves under a hundredth of the distance outstanding
 * once `duration` has passed, which is the point at which the figure has
 * visibly arrived.
 */
const DECAY = 5

/**
 * How close counts as arrived, as a fraction of the furthest the value has had
 * to travel on this trip. Relative rather than absolute because a figure eases
 * a probability between 0 and 1 as readily as a frequency in the thousands, and
 * a fixed epsilon is either a jump in one of those or an endless tail in the
 * other.
 */
const ARRIVED = 1e-3

/** Honoured on every run: a figure that eases starts snapping instead. */
const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches

/**
 * A value that travels to where the control put it instead of arriving there.
 *
 * A slider is a discrete thing — a step of 1, a step of 0.5 — so everything
 * downstream of one jumps, and a curve that jumps reads as a *different* curve
 * rather than as the same curve responding. The learner loses the thing the
 * figure exists to show: not what the answer is at 7%, but which way it moves
 * as you push the rate up. Motion is the argument, and snapping throws it away.
 *
 * Everything else in the app already moves this way — the strips settle, the
 * status line morphs, the play glyph turns over — so a figure that snaps is the
 * one part of the panel that feels like a different program.
 *
 * The value chases the target exponentially: every frame it closes the same
 * *fraction* of whatever gap is left, scaled by how long that frame took. The
 * shape is an ease-out, but it is one the target can be moved under. A tween
 * cannot be: it is a journey between two fixed points, so a new target means a
 * new journey, and a dragged slider hands it a new target every frame — the
 * tween spends the drag being restarted and the value is left behind at the
 * position the drag began from. Closing a fraction of the current gap has no
 * such state to throw away. The value tracks a drag a few frames behind the
 * finger and settles the moment it stops, and there is nothing to retarget.
 *
 * ```ts
 * const shownRate = useEased(rate)   // draw with this
 * // ...and keep the panel on `rate`, which is the answer rather than the journey
 * ```
 */
export function useEased(target: number, duration = SETTLE): number {
  const [value, setValue] = useState(target)

  // All read inside the frame loop, which is deliberately *not* restarted when
  // the target moves — being restarted is what made it lag. So everything it
  // needs reaches it through a ref instead of through a closure.
  const goal = useRef(target)
  const span = useRef(duration)
  goal.current = target
  span.current = duration

  /** The number on screen, at full precision and without waiting on a render. */
  const shown = useRef(value)
  /** The longest way the value has had to go on this trip. See `ARRIVED`. */
  const furthest = useRef(0)
  const frame = useRef(0)

  useEffect(() => {
    if (shown.current === target) return

    if (duration <= 0 || prefersReducedMotion()) {
      cancelAnimationFrame(frame.current)
      frame.current = 0
      shown.current = target
      setValue(target)
      return
    }

    // Already chasing. It reads the new target out of the ref by itself, so
    // there is nothing to restart — and restarting it would cost the frame it
    // takes to measure a step, which under a drag is every frame there is.
    if (frame.current) return

    let previous: number | null = null

    const tick = (now: number) => {
      // No clamp on the step: a tab that was in the background comes back to a
      // gap of minutes, and the honest answer to "where has it got to by now"
      // is "there", which is what an unclamped step arrives at.
      const step = previous === null ? 0 : now - previous
      previous = now

      const aim = goal.current
      const gap = aim - shown.current
      furthest.current = Math.max(furthest.current, Math.abs(gap))

      const next =
        Math.abs(gap) <= furthest.current * ARRIVED
          ? aim
          : shown.current + gap * (1 - Math.exp((-step * DECAY) / span.current))

      shown.current = next
      setValue(next)

      if (next === aim) {
        frame.current = 0
        furthest.current = 0
        return
      }
      frame.current = requestAnimationFrame(tick)
    }

    frame.current = requestAnimationFrame(tick)
    // `value` is deliberately not a dependency, and neither is anything the
    // loop reads: the effect exists only to notice that there is somewhere new
    // to be and to start the loop if it had stopped.
  }, [target, duration])

  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current)
      frame.current = 0
    },
    []
  )

  return value
}
