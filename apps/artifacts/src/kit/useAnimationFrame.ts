import { useEffect, useRef } from "react"

/**
 * Runs `frame` once per animation frame with elapsed and delta seconds.
 *
 * Time is passed in rather than counted in frames, so a simulation runs at the
 * same speed on a 60Hz and a 120Hz display.
 */
export function useAnimationFrame(
  frame: (elapsedSeconds: number, deltaSeconds: number) => void,
  options: { running?: boolean } = {}
): void {
  const running = options.running ?? true
  const callback = useRef(frame)
  callback.current = frame

  useEffect(() => {
    if (!running) return
    let handle = 0
    let start: number | null = null
    let previous: number | null = null

    const tick = (now: number) => {
      start ??= now
      const elapsed = (now - start) / 1000
      const delta = previous === null ? 0 : (now - previous) / 1000
      previous = now
      callback.current(elapsed, delta)
      handle = requestAnimationFrame(tick)
    }

    handle = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(handle)
  }, [running])
}
