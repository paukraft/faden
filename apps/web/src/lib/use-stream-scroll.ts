import { useHotkey } from "@tanstack/react-hotkeys"
import type { RefObject } from "react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"

/**
 * Where the "you are here" line sits, as a fraction of the visible stream. The
 * middle, because that is where you are actually reading — a line near the top
 * hands the turn over the moment its first line appears, long before you get
 * there.
 */
const READING_LINE = 0.5

/**
 * Where a turn's opening is parked when the stream scrolls to it — a jump from
 * the legend, or an answer arriving. High enough that there is something to read
 * under it without the view moving again, and clear of the reading line, so a
 * turn that lands here is current the moment it does.
 */
const TURN_LINE = 0.3

/** Sub-pixel scroll heights mean exact equality never holds. */
const BOTTOM_SLACK = 2

/** An element's top, in the container's scroll coordinates. */
function offsetWithin(container: HTMLElement, element: HTMLElement) {
  return (
    element.getBoundingClientRect().top -
    container.getBoundingClientRect().top +
    container.scrollTop
  )
}

type StreamScroll = {
  /** the stop the reader is currently on */
  activeStopId: string | undefined
  atBottom: boolean
}

/** Last anchor whose top has crossed the reading line. Order-dependent. */
function lastCrossed(anchorIds: Array<string>, line: number) {
  let crossed: string | undefined

  for (const anchorId of anchorIds) {
    const element = document.getElementById(anchorId)
    if (!element || element.getBoundingClientRect().top > line) break
    crossed = anchorId
  }

  return crossed
}

/**
 * Where the reader is in the stream: the stop under the reading line, and
 * whether the end is in view. Everything the legend, the stream and the sidecar
 * show is derived from that one stop, so there is one listener and one
 * measurement pass.
 */
export function useStreamScroll(
  containerRef: RefObject<HTMLElement | null>,
  stopIds: Array<string>
): StreamScroll {
  const [scroll, setScroll] = useState<StreamScroll>({
    activeStopId: stopIds[0],
    atBottom: false,
  })

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let frame = 0

    const measure = () => {
      frame = 0
      const bounds = container.getBoundingClientRect()
      const line = bounds.top + bounds.height * READING_LINE

      setScroll({
        activeStopId: lastCrossed(stopIds, line) ?? stopIds[0],
        atBottom:
          container.scrollHeight -
            container.scrollTop -
            container.clientHeight <=
          BOTTOM_SLACK,
      })
    }

    const schedule = () => {
      frame ||= requestAnimationFrame(measure)
    }

    measure()
    container.addEventListener("scroll", schedule, { passive: true })
    window.addEventListener("resize", schedule)

    return () => {
      container.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", schedule)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [containerRef, stopIds])

  return scroll
}

/**
 * Blank space before the first stop, so its opening can be parked too. The
 * mirror of the tail: the intro alone is shorter than the run-up to the turn
 * line, so without it the stream is already scrolled past its opening turns the
 * moment it is at the top — the first thing a topic says can never be the thing
 * being read, and the legend opens on the third turn instead of the first.
 */
export function useHeadSpace(
  containerRef: RefObject<HTMLElement | null>,
  firstStopId: string | undefined
) {
  const spacerRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const container = containerRef.current
    const spacer = spacerRef.current
    if (!container || !spacer) return

    const anchor = firstStopId ? document.getElementById(firstStopId) : null
    if (!anchor) {
      spacer.style.height = "0px"
      return
    }

    const measure = () => {
      // What already sits above the anchor, the spacer itself aside — so the
      // measurement does not chase the height it is about to set.
      const above = offsetWithin(container, anchor) - spacer.offsetHeight

      spacer.style.height = `${Math.max(
        0,
        container.clientHeight * TURN_LINE - above
      )}px`
    }

    measure()
    // the container for viewport changes, the anchor because the intro above it
    // reflows with the width the anchor is measured at
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    observer.observe(anchor)

    return () => observer.disconnect()
  }, [containerRef, firstStopId])

  return spacerRef
}

/**
 * Blank space after the last stop, so its opening can still be parked. Without
 * it the stream runs out of scroll before a short final answer gets up there,
 * and it never becomes current — the legend and the sidecar stay stuck on the
 * turn above.
 *
 * Only the shortfall: a last turn already taller than the space under the line
 * needs none, so the stream ends where its content does. Written to the node
 * rather than held as state, because the room has to exist in the same frame the
 * answer does — a re-render lands a frame after the scroll that needs it.
 */
export function useTailSpace(
  containerRef: RefObject<HTMLElement | null>,
  lastStopId: string | undefined
) {
  const spacerRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const container = containerRef.current
    const spacer = spacerRef.current
    if (!container || !spacer) return

    const anchor = lastStopId ? document.getElementById(lastStopId) : null
    if (!anchor) {
      spacer.style.height = "0px"
      return
    }

    const measure = () => {
      // What already sits below the anchor, the spacer itself aside — so the
      // measurement does not chase the height it is about to set.
      const below =
        container.scrollHeight -
        spacer.offsetHeight -
        offsetWithin(container, anchor)

      spacer.style.height = `${Math.max(
        0,
        container.clientHeight * (1 - TURN_LINE) - below
      )}px`
    }

    measure()
    // the container for viewport changes, the anchor for a reply still arriving
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    observer.observe(anchor)

    return () => observer.disconnect()
  }, [containerRef, lastStopId])

  return spacerRef
}

/**
 * Height of the floating composer, so the stream can pad by exactly that much —
 * then "scrolled to the bottom" and "nothing left under the composer" are the same
 * moment, and the textarea growing keeps them in sync.
 */
export function useElementHeight(ref: RefObject<HTMLElement | null>) {
  const [height, setHeight] = useState(0)

  useEffect(() => {
    const element = ref.current
    if (!element) return

    const observer = new ResizeObserver(() => setHeight(element.offsetHeight))
    observer.observe(element)

    return () => observer.disconnect()
  }, [ref])

  return height
}

/** A jump the reader is being carried through is still theirs to press on from. */
const IN_FLIGHT = 600

/** A parked anchor sits on the line, and rounding must not count it as crossed. */
const LINE_SLACK = 4

/**
 * Arrow keys walk the stream message by message, parking each one exactly where
 * a jump from the legend would — the same navigation as the sidebar, on the
 * keys, so reading is stepping through what was said rather than scrolling.
 *
 * Where the step starts is read off the page rather than remembered: whether
 * they arrived by key, by legend or by scrolling, the next message is the next
 * one past the line. `enabled` is for when the keys belong to something over the
 * stream; text fields already keep their own.
 */
export function useMessageKeys(
  containerRef: RefObject<HTMLElement | null>,
  anchorIds: Array<string>,
  enabled = true
) {
  const sent = useRef<{ anchorId: string; at: number } | undefined>(undefined)

  const step = (direction: 1 | -1) => {
    const container = containerRef.current
    if (!container) return

    const line =
      container.getBoundingClientRect().top + container.clientHeight * TURN_LINE
    // Dropped as they are rendered — an empty tool round leaves an id behind
    // with nothing on the page under it.
    const anchors = anchorIds.flatMap((anchorId) => {
      const top = document.getElementById(anchorId)?.getBoundingClientRect().top
      return top === undefined ? [] : [{ anchorId, top }]
    })

    // The message being read counts as above the line, so Up returns to its
    // opening before going any further back. They are in document order, which
    // makes the ones above it a prefix.
    let index =
      direction > 0
        ? anchors.findIndex((anchor) => anchor.top > line + LINE_SLACK)
        : anchors.filter((anchor) => anchor.top < line - LINE_SLACK).length - 1

    // A jump is still playing out under a second press, and the page it would
    // be measured against has not arrived yet — so step on from where the last
    // press was heading instead of asking for it again.
    if (
      sent.current &&
      performance.now() - sent.current.at < IN_FLIGHT &&
      anchors[index]?.anchorId === sent.current.anchorId
    ) {
      index += direction
    }

    // Either end of the conversation is as far as it goes.
    if (index < 0 || index >= anchors.length) return

    const { anchorId } = anchors[index]
    sent.current = { anchorId, at: performance.now() }
    scrollToStop(container, anchorId)
  }

  useHotkey("ArrowUp", () => step(-1), { enabled })
  useHotkey("ArrowDown", () => step(1), { enabled })
}

/**
 * Parks a stop's opening on the turn line. One move for both ways of arriving at
 * a turn — jumping to it from the legend and having it stream in — so a new
 * answer settles exactly where navigating to it would have put it. Smooth unless
 * the reader asked for less motion, or the jump is one they never saw the start
 * of.
 */
export function scrollToStop(
  container: HTMLElement | null,
  anchorId: string,
  instant = false
) {
  const anchor = document.getElementById(anchorId)
  if (!container || !anchor) return

  container.scrollTo({
    top: offsetWithin(container, anchor) - container.clientHeight * TURN_LINE,
    behavior:
      instant || window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
  })
}
