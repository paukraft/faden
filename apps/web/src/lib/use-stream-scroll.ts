import { useHotkey } from "@tanstack/react-hotkeys"
import type { RefObject } from "react"
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"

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

/** A jump takes about a third of a second; none of them take this long. */
const IN_FLIGHT = 900

/** A parked anchor sits on the line, and rounding must not count it off it. */
const LINE_SLACK = 4

/**
 * Where the reader was last carried to, and when.
 *
 * A jump — an arrow key, the legend, an answer parking itself — is a statement
 * about where the reader now is, and while it plays out the page is the last
 * place to ask: it spends the next third of a second animating through every
 * turn in between, and a position read off it there is a guess at where they
 * were on the way. So the jump is remembered, and it is what the legend shows
 * and what the next key press steps on from.
 *
 * Module scope because there is one stream, and because the jump outlives the
 * render that asked for it — which is the whole point of holding it.
 */
let carried: { anchorId: string; at: number } | undefined

/** Woken when a jump is asked for, so the spy can publish it before it lands. */
const watchers = new Set<() => void>()

/**
 * The stop the reader was carried to, while that is still where they are:
 * either the jump is still running, or it ended and they have not scrolled off
 * what it put under the line. Anything else is them having scrolled for
 * themselves, and the page is the truth again.
 */
function carriedStop(container: HTMLElement) {
  if (!carried) return undefined

  if (
    performance.now() - carried.at < IN_FLIGHT ||
    isParked(container, carried.anchorId)
  )
    return carried.anchorId

  carried = undefined
  return undefined
}

/** Whether the stop is sitting on the turn line, where a jump leaves it. */
function isParked(container: HTMLElement, anchorId: string) {
  const anchor = document.getElementById(anchorId)
  if (!anchor) return false

  const bounds = container.getBoundingClientRect()

  return (
    Math.abs(
      anchor.getBoundingClientRect().top -
        (bounds.top + container.clientHeight * TURN_LINE)
    ) <= LINE_SLACK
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
 * Where the reader is in the stream: the stop they were last carried to, or,
 * once they are reading under their own steam, the one under the reading line.
 * Everything the legend, the stream and the sidecar show is derived from that
 * one stop, so there is one listener and one measurement pass.
 *
 * The carried stop first because a jump says where they are more exactly than
 * the page does: held across the animation, the legend moves once per press
 * instead of flickering through every turn passed over, and a short message
 * parked on the turn line stays the one being read rather than handing over to
 * whatever the reading line below it happens to have reached.
 */
export function useStreamScroll(
  containerRef: RefObject<HTMLElement | null>,
  stopIds: Array<string>
): StreamScroll {
  const [scroll, setScroll] = useState<StreamScroll>({
    activeStopId: stopIds[0],
    atBottom: false,
  })

  // The listener is torn down and rebuilt when the stops themselves change, and
  // not when the array holding them is merely rebuilt — which it is on every
  // render that touches the topic. Read through a ref so the measurement still
  // sees the current list without the list being what re-subscribes.
  const ids = useRef(stopIds)
  ids.current = stopIds
  const key = stopIds.join("\n")

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let frame = 0

    const measure = () => {
      frame = 0
      const bounds = container.getBoundingClientRect()
      const line = bounds.top + bounds.height * READING_LINE

      // A carried stop from the topic before this one is a stop this stream does
      // not have; it is dropped rather than held, like any other stop that is
      // gone.
      const held = carriedStop(container)

      const next: StreamScroll = {
        activeStopId:
          (held !== undefined && ids.current.includes(held)
            ? held
            : lastCrossed(ids.current, line)) ?? ids.current[0],
        atBottom:
          container.scrollHeight -
            container.scrollTop -
            container.clientHeight <=
          BOTTOM_SLACK,
      }

      // Held to the same value rather than a fresh object saying the same
      // thing. A measurement happens on every frame of every scroll, and the
      // whole transcript hangs off this: handing back a new object each time
      // re-renders all of it for a position that has not moved. It is also what
      // makes the pass reentrant — a re-render that reaches this effect again
      // would measure, publish, and re-render, without end.
      setScroll((previous) =>
        previous.activeStopId === next.activeStopId &&
        previous.atBottom === next.atBottom
          ? previous
          : next
      )
    }

    const schedule = () => {
      frame ||= requestAnimationFrame(measure)
    }

    measure()
    container.addEventListener("scroll", schedule, { passive: true })
    window.addEventListener("resize", schedule)
    // A jump is a move before it is a scroll: this is what puts the reader on
    // the stop they asked for on the press, rather than a frame into the
    // animation towards it.
    watchers.add(schedule)

    return () => {
      container.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", schedule)
      watchers.delete(schedule)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [containerRef, key])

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
 * Reading back past what was loaded.
 *
 * A cold load takes the tail of the conversation, because a topic thread runs
 * for months — so the top of the stream is usually the middle of the course. The
 * page before it is pulled as the reader approaches, which is what makes reading
 * backwards scrolling rather than waiting.
 *
 * Distance from the bottom is what a prepend leaves alone; `scrollTop` is not,
 * and letting the browser keep it would drop the reader a page further back
 * every time one lands. It is taken before the request goes out, restored in the
 * same frame the messages are committed, and dropped if the page never came.
 */
export function useOlderMessages(
  containerRef: RefObject<HTMLElement | null>,
  loadOlder: () => Promise<boolean>,
  /** Oldest message loaded — changes exactly when the stream grows upwards. */
  topId: string | undefined
) {
  const held = useRef<number | null>(null)
  const inFlight = useRef<Promise<boolean> | null>(null)

  /** One page back, the reading position held across it. */
  const pull = useCallback(() => {
    if (inFlight.current) return inFlight.current

    const container = containerRef.current
    if (container) held.current = container.scrollHeight - container.scrollTop

    const request = loadOlder()
      .then((grew) => {
        if (!grew) held.current = null
        return grew
      })
      .finally(() => {
        inFlight.current = null
      })

    inFlight.current = request
    return request
  }, [containerRef, loadOlder])

  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container || held.current === null) return

    container.scrollTop = container.scrollHeight - held.current
    held.current = null
  }, [containerRef, topId])

  // A screenful of run-up, so the request is usually already answered by the
  // time the reader gets there. Restoring the position above scrolls, which
  // brings this round again — so a page that renders shorter than the window,
  // as one mostly made of tool rounds does, keeps pulling until it is not.
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const check = () => {
      if (container.scrollTop < container.clientHeight) void pull()
    }

    check()
    container.addEventListener("scroll", check, { passive: true })

    return () => container.removeEventListener("scroll", check)
  }, [containerRef, pull])

  return pull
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

/**
 * Arrow keys walk the stream message by message, parking each one exactly where
 * a jump from the legend would — the same navigation as the sidebar, on the
 * keys, so reading is stepping through what was said rather than scrolling.
 *
 * A press steps on from the message the reader was last carried to, so holding
 * the key down is a walk down the list: one message per press, however far
 * behind the animation is. The page is only asked when there is nothing being
 * carried — they scrolled here themselves, and the next message is the next one
 * past the line, whichever way they came at it. `enabled` is for when the keys
 * belong to something over the stream; text fields already keep their own.
 */
export function useMessageKeys(
  containerRef: RefObject<HTMLElement | null>,
  anchorIds: Array<string>,
  enabled = true
) {
  const step = (direction: 1 | -1) => {
    const container = containerRef.current
    if (!container) return

    // Dropped as they are rendered — an empty tool round leaves an id behind
    // with nothing on the page under it. Their elements rather than their tops:
    // a walk down the list is an index, and measuring for one is a layout the
    // key never needed.
    const anchors = anchorIds.flatMap((anchorId) => {
      const element = document.getElementById(anchorId)
      return element ? [{ anchorId, element }] : []
    })

    // A legend jump lands on a lesson divider, which is not one of these; there
    // is nothing to step on from, so the page answers, and the divider's first
    // message is what is below the line anyway.
    const held = carriedStop(container)
    const from = anchors.findIndex((anchor) => anchor.anchorId === held)

    const index =
      from >= 0 ? from + direction : underLine(container, anchors, direction)

    // Either end of the conversation is as far as it goes.
    if (index < 0 || index >= anchors.length) return

    scrollToStop(container, anchors[index].anchorId)
  }

  useHotkey("ArrowUp", () => step(-1), { enabled })
  useHotkey("ArrowDown", () => step(1), { enabled })
}

/**
 * The step to take from where the page happens to be sitting — the reader
 * scrolled here, so there is no cursor to walk. The message being read counts as
 * above the line, so Up returns to its opening before going any further back;
 * they are in document order, which makes the ones above it a prefix.
 */
function underLine(
  container: HTMLElement,
  anchors: Array<{ element: HTMLElement }>,
  direction: 1 | -1
) {
  const line =
    container.getBoundingClientRect().top + container.clientHeight * TURN_LINE
  const tops = anchors.map(
    (anchor) => anchor.element.getBoundingClientRect().top
  )

  return direction > 0
    ? tops.findIndex((top) => top > line + LINE_SLACK)
    : tops.filter((top) => top < line - LINE_SLACK).length - 1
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

  // Before the scroll, and told to whoever is reading a position off this: the
  // reader is on this stop from the press, not from wherever the animation
  // towards it has reached by the next frame.
  carried = { anchorId, at: performance.now() }
  for (const watcher of watchers) watcher()

  container.scrollTo({
    top: offsetWithin(container, anchor) - container.clientHeight * TURN_LINE,
    behavior:
      instant || window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
  })
}

/**
 * The same jump, for a stop that may not be on the page yet.
 *
 * The legend lists every lesson the course has taught and only the tail of the
 * conversation is loaded, so jumping to lesson one is a request for messages the
 * client has never seen. Pages back until the stop is genuinely there, or until
 * there is nothing older left to ask for — and lands instantly when it had to,
 * because a reader who pressed lesson one did not watch the scroll on the way.
 */
export async function scrollToDistantStop(
  container: HTMLElement | null,
  anchorId: string,
  loadOlder: () => Promise<boolean>
) {
  let paged = false

  while (!settled(container, anchorId)) {
    if (!(await loadOlder())) break
    paged = true
    // Each page lands a render later than the promise it came on.
    await new Promise(requestAnimationFrame)
  }

  scrollToStop(container, anchorId, paged)
}

/**
 * Whether the stop is where it will stay.
 *
 * A lesson's divider is drawn above the oldest turn of that lesson which has
 * arrived, so one sitting at the top of the stream is provisional — the page
 * before it moves the divider and leaves the reader parked in the middle of a
 * lesson they asked for the start of. Room above it is what says otherwise, and
 * it is the same room a jump wants anyway: something to have read on the way in.
 */
function settled(container: HTMLElement | null, anchorId: string) {
  const anchor = document.getElementById(anchorId)
  if (!container || !anchor) return false

  return offsetWithin(container, anchor) > container.clientHeight
}
