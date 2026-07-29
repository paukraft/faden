import { useRef } from "react"

/**
 * State a figure carries from one frame to the next, and that React must not
 * throw away when a slider moves.
 *
 * Anything the learner can steer has to be *integrated* — advanced by `delta`
 * every frame — rather than computed from `elapsed`. A position worked out as
 * `rate × elapsed` is a claim about where the thing has been for the whole run,
 * so nudging the rate rewrites its history and it jumps, usually backwards. The
 * fix is to keep the running value somewhere and add to it, and the place to
 * keep it is here.
 *
 * A `useState` would rerender sixty times a second for something nothing reads
 * except the next frame. A bare `useRef` is the right tool and has a trap in
 * it: `useRef(makeParticles())` rebuilds the particles on every render and
 * throws them away, which is invisible until the figure is dragged and the gas
 * resets on every pixel of the drag. So the value is built once, lazily, and
 * handed back as a plain mutable object for `draw` to advance in place.
 *
 * ```ts
 * const motion = useMotion(() => ({ angle: 0, specks: gas(12) }))
 * // inside draw:
 * motion.angle += rate * clock.delta
 * ```
 */
export function useMotion<T extends object>(create: () => T): T {
  const held = useRef<T | null>(null)
  held.current ??= create()
  return held.current
}
