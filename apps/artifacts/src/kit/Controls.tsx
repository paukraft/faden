import { useRef, useState, type PointerEvent, type ReactNode } from "react"
import { Card } from "@workspace/ui/components/card"
import { cn } from "@workspace/ui/lib/utils"
import { formatNumber } from "./format.ts"

/**
 * Controls modelled on Josh Puckett's DialKit (MIT), rebuilt on our own tokens.
 *
 * The idea worth taking is that the row *is* the slider: label, value and track
 * are one strip instead of three columns, which in a 27rem side panel is the
 * difference between a control that fits and one that has to choose between a
 * readable label and a draggable track. Everything else here follows from that
 * — the handle only appears once you are pointing at the strip, and gets out of
 * the way when it would sit on top of the text it shares the row with.
 *
 * Rewritten rather than installed: DialKit ships a whole floating debug panel
 * and its own dark theme, and we want two components in our palette.
 */

/** Below this many discrete positions, a click snaps to steps, not deciles. */
const DISCRETE_LIMIT = 10

/** Pointer travel that separates "clicked the strip" from "started dragging". */
const CLICK_THRESHOLD = 3

/** Rubber band: slack before it gives, how far past, and how far it stretches. */
const DEAD_ZONE = 32
const CURSOR_RANGE = 200
const MAX_STRETCH = 8

/** Inset of the label and value inside the strip, and the handle's clearance. */
const EDGE = 10
const HANDLE_BUFFER = 8

function decimalsForStep(step: number): number {
  const text = step.toString()
  const dot = text.indexOf(".")
  return dot === -1 ? 0 : text.length - dot - 1
}

function roundValue(value: number, step: number): number {
  return Number.parseFloat(
    (Math.round(value / step) * step).toFixed(decimalsForStep(step))
  )
}

/**
 * Magnetic tenths. A click lands on a round fraction of the range if it was
 * aiming for one, and is left alone if it clearly was not.
 */
function snapToDecile(value: number, min: number, max: number): number {
  const normalized = (value - min) / (max - min)
  const nearest = Math.round(normalized * 10) / 10
  if (Math.abs(normalized - nearest) <= 0.03125) {
    return min + nearest * (max - min)
  }
  return value
}

export interface SliderProps {
  label: ReactNode
  value: number
  min: number
  max: number
  step?: number
  /** Shown after the value, e.g. "m" or "Hz". */
  unit?: string
  onChange: (value: number) => void
}

/**
 * One draggable strip: label on the left, live value on the right, fill behind.
 *
 * Dragging tracks the pointer exactly; a click springs to the nearest tenth of
 * the range, so "put gravity on the moon" is a tap rather than a negotiation.
 */
export function Slider({
  label,
  value,
  min,
  max,
  step = 0.01,
  unit,
  onChange,
}: SliderProps) {
  const stripRef = useRef<HTMLDivElement>(null)
  const labelRef = useRef<HTMLSpanElement>(null)
  const valueRef = useRef<HTMLSpanElement>(null)

  const [hovered, setHovered] = useState(false)
  const [pressed, setPressed] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [stretch, setStretch] = useState(0)

  // Set while the fill is travelling on its own, so the pointer never drags
  // against a transition.
  const [settling, setSettling] = useState(false)

  // Pointer bookkeeping lives in refs, not state: a pointerdown and the
  // pointerup that follows it can land in the same tick, and a handler reading
  // its own not-yet-committed state would drop the click.
  const origin = useRef<{ x: number; y: number } | null>(null)
  const holding = useRef(false)
  const moved = useRef(false)

  const percent = ((value - min) / (max - min)) * 100
  const active = hovered || pressed

  const valueAt = (clientX: number) => {
    const strip = stripRef.current
    if (!strip) return value
    const rect = strip.getBoundingClientRect()
    const fraction = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
    return min + fraction * (max - min)
  }

  const overshoot = (clientX: number, sign: number) => {
    const rect = stripRef.current?.getBoundingClientRect()
    if (!rect) return 0
    const past = sign < 0 ? rect.left - clientX : clientX - rect.right
    const beyond = Math.max(0, past - DEAD_ZONE)
    return sign * MAX_STRETCH * Math.sqrt(Math.min(beyond / CURSOR_RANGE, 1))
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    origin.current = { x: event.clientX, y: event.clientY }
    holding.current = true
    moved.current = false
    setPressed(true)
    setSettling(false)
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!holding.current || !origin.current) return

    if (
      !moved.current &&
      Math.hypot(
        event.clientX - origin.current.x,
        event.clientY - origin.current.y
      ) > CLICK_THRESHOLD
    ) {
      moved.current = true
      setDragging(true)
    }
    if (!moved.current) return

    const rect = stripRef.current?.getBoundingClientRect()
    if (rect) {
      if (event.clientX < rect.left) setStretch(overshoot(event.clientX, -1))
      else if (event.clientX > rect.right) setStretch(overshoot(event.clientX, 1))
      else setStretch(0)
    }

    onChange(roundValue(valueAt(event.clientX), step))
  }

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!holding.current) return

    if (!moved.current) {
      // A click is an aim, not a measurement: let it land somewhere round.
      const raw = valueAt(event.clientX)
      const landed =
        (max - min) / step <= DISCRETE_LIMIT
          ? min + Math.round((raw - min) / step) * step
          : snapToDecile(raw, min, max)
      setSettling(true)
      onChange(roundValue(Math.min(max, Math.max(min, landed)), step))
    }

    setStretch(0)
    setPressed(false)
    setDragging(false)
    holding.current = false
    origin.current = null
  }

  const nudge = (event: React.KeyboardEvent) => {
    const jump = { PageUp: 10, PageDown: -10 }[event.key]
    const single = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[
      event.key
    ]

    let next: number | null = null
    if (event.key === "Home") next = min
    else if (event.key === "End") next = max
    else if (jump) next = value + jump * step
    else if (single) next = value + single * step
    if (next === null) return

    event.preventDefault()
    setSettling(true)
    onChange(roundValue(Math.min(max, Math.max(min, next)), step))
  }

  // The handle shares the row with the label and the value, so it steps aside
  // rather than sitting on either of them.
  const width = stripRef.current?.offsetWidth ?? 0
  const labelEnd = labelRef.current?.offsetWidth ?? 0
  const valueStart = valueRef.current?.offsetWidth ?? 0
  const crowded =
    width > 0 &&
    (percent < ((EDGE + labelEnd + HANDLE_BUFFER) / width) * 100 ||
      percent > ((width - EDGE - valueStart - HANDLE_BUFFER) / width) * 100)

  const shown = `${formatNumber(value, decimalsForStep(step))}${unit ? ` ${unit}` : ""}`

  return (
    <div
      ref={stripRef}
      role="slider"
      tabIndex={0}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={shown}
      onKeyDown={nudge}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={cn(
        "relative flex h-9 touch-none items-center overflow-hidden rounded-lg",
        "bg-foreground/[0.06] transition-[width,translate] select-none",
        "outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
        dragging ? "cursor-grabbing duration-0" : "cursor-pointer duration-300",
        dragging ? "" : "ease-[cubic-bezier(0.34,1.3,0.64,1)]"
      )}
      style={{
        width: `calc(100% + ${Math.abs(stretch)}px)`,
        translate: `${stretch < 0 ? stretch : 0}px`,
      }}
    >
      {/* Tenths, so a click has something visible to aim at. */}
      {Array.from({ length: 9 }, (_, index) => (
        <span
          key={index}
          aria-hidden
          className={cn(
            "absolute h-2 w-px -translate-x-1/2 rounded-full bg-foreground/20",
            "transition-opacity duration-200",
            active ? "opacity-100" : "opacity-0"
          )}
          style={{ left: `${(index + 1) * 10}%` }}
        />
      ))}

      <span
        aria-hidden
        className={cn(
          "absolute inset-y-0 left-0 transition-colors duration-150",
          active ? "bg-foreground/[0.17]" : "bg-foreground/[0.11]",
          settling && !dragging
            ? "transition-[width,background-color] duration-300 ease-[cubic-bezier(0.34,1.3,0.64,1)]"
            : "duration-0"
        )}
        style={{ width: `${percent}%` }}
      />

      <span
        aria-hidden
        className={cn(
          "absolute top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-foreground",
          "transition-[opacity,scale,left] duration-200",
          settling && !dragging
            ? "duration-300 ease-[cubic-bezier(0.34,1.3,0.64,1)]"
            : dragging
              ? "transition-[opacity,scale] duration-150"
              : "",
          !active
            ? "scale-x-[0.25] opacity-0"
            : crowded
              ? "scale-y-75 opacity-10"
              : dragging
                ? "opacity-90"
                : "opacity-50"
        )}
        style={{ left: `max(5px, calc(${percent}% - 9px))` }}
      />

      <span
        ref={labelRef}
        className="pointer-events-none relative ml-2.5 min-w-0 truncate text-muted-foreground"
      >
        {label}
      </span>
      <span
        ref={valueRef}
        className={cn(
          "relative mr-2.5 ml-auto shrink-0 pl-2 tabular-nums transition-colors duration-150",
          active ? "text-foreground" : "text-muted-foreground"
        )}
      >
        {shown}
      </span>
    </div>
  )
}

/** Groups controls so they read as one unit with the figure above them. */
export function Controls({ children }: { children: ReactNode }) {
  return (
    <Card className="mt-3 gap-1 px-2 py-2" size="sm">
      {children}
    </Card>
  )
}

/**
 * A derived quantity, shown next to the controls that produce it.
 *
 * Deliberately not a strip: the strips are the things you can grab, and a
 * readout that looked like one would be inviting a drag that does nothing.
 */
export function Readout({
  label,
  value,
  unit,
}: {
  label: ReactNode
  value: string | number
  unit?: string
}) {
  return (
    <div className="mt-1 flex justify-between gap-3 border-t px-2.5 pt-2">
      <span className="text-muted-foreground">{label}</span>
      <strong className="shrink-0 tabular-nums">
        {typeof value === "number" ? formatNumber(value) : value}
        {unit ? <span className="text-muted-foreground"> {unit}</span> : null}
      </strong>
    </div>
  )
}
