import type { ComponentProps, CSSProperties } from "react"
import { useCallback, useEffect, useRef, useState } from "react"

import { cn } from "@workspace/ui/lib/utils"

/** How much of the list the edge fade eats where there is more behind it. */
const FADE = 20

/**
 * A list that scrolls once it runs out of room, and admits it at the edges.
 *
 * A cut-off row reads as the last row: nothing about a list that ends flush
 * with its box says the box is the thing that ended it. So the ends the reader
 * can keep going past fade out, and only those — a fade at the top of a list
 * already at its top would be a permanent decoration claiming to be a state.
 *
 * The fade is a mask on the scroller rather than a gradient laid over it, so it
 * costs nothing to place and does not have to be told what colour the surface
 * behind the list is.
 *
 * `keepInView` is a row the list follows: hand it whichever child is the one
 * that matters now and the list scrolls the least it can to show it, once,
 * when it becomes that row. Anywhere the reader takes the list after that is
 * left where they took it.
 */
function ScrollFade({
  keepInView,
  className,
  children,
  ...props
}: { keepInView?: HTMLElement | null } & ComponentProps<"div">) {
  const ref = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState({ above: false, below: false })

  const measure = useCallback(() => {
    const el = ref.current
    if (!el) return
    const room = el.scrollHeight - el.clientHeight
    const above = el.scrollTop > 1
    const below = el.scrollTop < room - 1
    setMore((prev) =>
      prev.above === above && prev.below === below ? prev : { above, below }
    )
  }, [])

  // One observer, re-aimed after every render. It watches the list's own box,
  // because the room a list has is half of whether anything is out of sight,
  // and each row, because a row that unfolds is still growing several hundred
  // milliseconds after the render that opened it. The state above is compared
  // before it is set, so a measurement that changes nothing ends there.
  const observer = useRef<ResizeObserver | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const watch = (observer.current ??= new ResizeObserver(measure))
    watch.disconnect()
    watch.observe(el)
    for (const row of el.children) watch.observe(row)
    measure()
  })

  useEffect(() => () => observer.current?.disconnect(), [])

  // Clear of the fade at whichever end it came in from: a row brought into view
  // and left sitting under the thing that says there is more is half an answer.
  useEffect(() => {
    const el = ref.current
    if (!el || !keepInView) return
    const list = el.getBoundingClientRect()
    const row = keepInView.getBoundingClientRect()
    const over = row.top - list.top - FADE
    const under = row.bottom - list.bottom + FADE
    const by = over < 0 ? over : under > 0 ? under : 0
    if (by) el.scrollTo({ top: el.scrollTop + by, behavior: "smooth" })
  }, [keepInView])

  return (
    <div
      ref={ref}
      data-slot="scroll-fade"
      onScroll={measure}
      className={cn("scroll-fade overflow-y-auto", className)}
      style={
        {
          "--scroll-fade-start": more.above ? `${FADE}px` : "0px",
          "--scroll-fade-end": more.below ? `${FADE}px` : "0px",
        } as CSSProperties
      }
      {...props}
    >
      {children}
    </div>
  )
}

export { ScrollFade }
