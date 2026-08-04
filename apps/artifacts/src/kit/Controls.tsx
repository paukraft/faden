import {
  createContext,
  useContext,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react"
import { Card } from "@workspace/ui/components/card"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@workspace/ui/components/tooltip"
import { cn } from "@workspace/ui/lib/utils"
import { formatNumber } from "./format.ts"
import { Tex } from "./Math.tsx"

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

/**
 * The letter this row stands for in the formula.
 *
 * The gap it closes is the one between "Heavy cart's mass" and the `m` in
 * <Tex>F = m·a</Tex>: a learner who has not yet welded the two together is
 * reading two unrelated panels, and the equation stays three letters no matter
 * how many times the caption prints it. Set in TeX rather than in italics so it
 * is the same glyph as the caption's, which is the entire basis on which the
 * learner is being asked to match them.
 *
 * It leads the row and takes a column of its own, so the letters stack into
 * something readable top to bottom — F, m, then a — while the words stay
 * aligned beside them. `""` holds that column empty, which is how a panel says
 * "this one is not in the equation" without breaking the column to say it.
 */
function FormulaSymbol({
  symbol,
  tone,
  says,
  describes,
}: {
  symbol: string
  tone?: Tone
  /** What the row said this letter is called, when it said. */
  says?: string
  /** The row's own words, which is what it is called when nothing else was. */
  describes?: string
}) {
  const told = says ?? describes

  const glyph = (
    <span
      // Named for anything not reading it with its eyes: a screen reader given
      // the raw glyph announces a maths italic mu, which is a description of
      // the character rather than of the quantity.
      role={told ? "img" : undefined}
      aria-label={told}
      className={cn(
        // Positioned so it stays above the scrim, which is positioned too and
        // would otherwise blur the very glyph it is there to clear a space for.
        "relative inline-flex min-w-4 shrink-0 justify-center",
        // Toned, it takes the row's colour; otherwise it sits a shade above the
        // words it leads, which is what makes it read as a marker and not a
        // first syllable.
        tone ? undefined : "text-foreground/70"
      )}
    >
      <Tex>{symbol}</Tex>
    </span>
  )

  if (!told) return glyph

  return (
    <Tooltip>
      {/* `pointer-events-auto` because the strips hold their labels out of the
          pointer's way so a drag starts wherever you grabbed — the letter is
          the one part of that label that has something to say back. Events
          still bubble to the strip, so a drag begun on the letter is a drag. */}
      <TooltipTrigger
        render={<span className="pointer-events-auto cursor-help" />}
      >
        {glyph}
      </TooltipTrigger>
      <TooltipContent>{told}</TooltipContent>
    </Tooltip>
  )
}

/**
 * Which ink in the figure a row is talking about.
 *
 * Named for the palette key the drawing uses rather than for a colour, because
 * the point is that they are the same decision made once: the row about the
 * heavy cart is `chart1` here for exactly as long as the heavy cart is
 * `palette.chart1` there, and the two cannot drift apart without someone
 * noticing. Spelled out rather than composed — Tailwind reads class names out
 * of the source and would never see `text-${tone}`.
 */
export type Tone =
  | "foreground"
  | "muted"
  | "chart1"
  | "chart2"
  | "chart3"
  | "chart4"
  | "chart5"
  | "chartContrast"
  | "thermalHot"
  | "thermalCold"

const TONE: Record<Tone, string> = {
  foreground: "text-foreground",
  muted: "text-muted-foreground",
  chart1: "text-chart-1",
  chart2: "text-chart-2",
  chart3: "text-chart-3",
  chart4: "text-chart-4",
  chart5: "text-chart-5",
  chartContrast: "text-chart-contrast",
  thermalHot: "text-thermal-hot",
  thermalCold: "text-thermal-cold",
}

/**
 * The strip every control in the card is cut from.
 *
 * One height, one surface, one radius, shared by the thing you drag, the thing
 * you hold, the thing you press and the thing you choose from — so a panel of
 * five controls reads as five rows of one instrument rather than as a form.
 * Kept in one constant because that only stays true while it is one decision.
 */
const STRIP = cn(
  "relative flex h-9 items-center overflow-hidden rounded-lg",
  "bg-foreground/[0.06] select-none",
  "outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
)

/**
 * The soft patch a strip's text sits on.
 *
 * Only the slider asks for one, and only because its tenths run straight
 * through the words: a hairline crossing the middle of an `e` is noise you read
 * around rather than notice. Blur rather than a panel of colour, because the
 * fill has to keep travelling under the text — a scrim opaque enough to cover a
 * tick would also cover the one thing the strip is reporting. Masked at the
 * edges so it ends in a fade rather than as a rectangle around the words.
 *
 * Softened, not erased, and the radius is set to that: the tenths still have to
 * be guessable behind the label, because they are what says this row is
 * something you drag. Wipe them out for the width of the words and the strip
 * reads as a readout that happens to have marks on one side of it.
 */
function Scrim() {
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute -inset-x-2 -inset-y-1 backdrop-blur-[1.5px]",
        "[mask-image:linear-gradient(to_right,transparent,black_10px,black_calc(100%-10px),transparent)]"
      )}
    />
  )
}

/** The left of a strip: its letter, then what it is called. */
function StripLabel({
  ref,
  symbol,
  symbolName,
  tone,
  centered,
  scrim,
  children,
}: {
  ref?: React.Ref<HTMLSpanElement>
  symbol?: string
  symbolName?: string
  tone?: Tone
  /**
   * For an action with nothing to report on the right. A lone word held to the
   * left of an otherwise empty strip reads as a row whose value failed to load;
   * centred, the same strip reads as the button it is.
   */
  centered?: boolean
  /** For the strips that draw something behind their own words. */
  scrim?: boolean
  children: ReactNode
}) {
  return (
    <span
      ref={ref}
      className={cn(
        "pointer-events-none relative flex min-w-0 shrink-0 items-center gap-1.5",
        centered ? "mx-auto" : "ml-2.5",
        tone ? TONE[tone] : "text-muted-foreground"
      )}
    >
      {scrim ? <Scrim /> : null}
      {symbol === undefined ? null : (
        <FormulaSymbol
          symbol={symbol}
          tone={tone}
          says={symbolName}
          describes={typeof children === "string" ? children : undefined}
        />
      )}
      <span className="relative truncate">{children}</span>
    </span>
  )
}

/** The right of a strip: the number, brightening while the control is live. */
function StripValue({
  ref,
  active,
  scrim,
  children,
}: {
  ref?: React.Ref<HTMLSpanElement>
  active: boolean
  /** For the strips that draw something behind their own number. */
  scrim?: boolean
  children: ReactNode
}) {
  return (
    <span
      ref={ref}
      className={cn(
        "relative mr-2.5 ml-auto shrink-0 pl-2 tabular-nums transition-colors duration-150",
        active ? "text-foreground" : "text-muted-foreground"
      )}
    >
      {scrim ? <Scrim /> : null}
      <span className="relative">{children}</span>
    </span>
  )
}

export interface SliderProps {
  label: ReactNode
  /**
   * Its letter in the formula, as TeX: `"F"`, `"m"`, `"\\lambda"`. `""` keeps
   * the column for a row that has no letter; omit it entirely on a panel where
   * nothing does.
   */
  symbol?: string
  /**
   * What that letter is called, for the tooltip on it — `"mu"`, `"delta t"`,
   * `"sigma, the sum of"`. A learner who cannot say a symbol cannot ask about
   * it; falling back to the row's own words is better than nothing but only
   * repeats what is already beside them.
   */
  symbolName?: string
  /** The colour this quantity is drawn in, so the row and the figure agree. */
  tone?: Tone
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
  symbol,
  symbolName,
  tone,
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
    const fraction = Math.min(
      1,
      Math.max(0, (clientX - rect.left) / rect.width)
    )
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
      else if (event.clientX > rect.right)
        setStretch(overshoot(event.clientX, 1))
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
        STRIP,
        "touch-none transition-[width,translate]",
        dragging ? "cursor-grabbing duration-0" : "cursor-pointer duration-300",
        dragging ? "" : "ease-[cubic-bezier(0.34,1.3,0.64,1)]"
      )}
      style={{
        width: `calc(100% + ${Math.abs(stretch)}px)`,
        translate: `${stretch < 0 ? stretch : 0}px`,
      }}
    >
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

      {/* Tenths, so a click has something visible to aim at — and standing there
          at rest, because they are also what says this strip is a thing you
          drag. A row that looks like a readout until you happen to point at it
          is a row most learners never point at. Faint until then: present
          enough to be an invitation, quiet enough not to compete with the
          number it sits behind. */}
      {Array.from({ length: 9 }, (_, index) => (
        <span
          key={index}
          aria-hidden
          className={cn(
            "absolute h-2 w-px -translate-x-1/2 rounded-full bg-foreground/35",
            "transition-opacity duration-200",
            active ? "opacity-100" : "opacity-70"
          )}
          style={{ left: `${(index + 1) * 10}%` }}
        />
      ))}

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

      <StripLabel
        ref={labelRef}
        symbol={symbol}
        symbolName={symbolName}
        tone={tone}
        scrim
      >
        {label}
      </StripLabel>
      <StripValue ref={valueRef} active={active} scrim>
        {shown}
      </StripValue>
    </div>
  )
}

/**
 * A strip you hold down: the action equivalent of a slider row.
 *
 * Built as a sibling of `Slider` rather than as a `Button` because of where it
 * lives. A pair of filled buttons above the card is a second visual system
 * arriving for two words — heavier ink than anything else in the panel, sized
 * for a form — and the eye reads them as the primary thing on screen when they
 * are one of five rows. The same strip, in the same card, in the same ink says
 * "this is another row of the panel, and this one you press".
 *
 * The fill is the state: it sweeps across while the pointer is down and
 * retracts when it lifts, which is the only report the learner gets that a
 * force is being applied for exactly as long as they hold it.
 */
export function Hold({
  label,
  symbol,
  symbolName,
  tone,
  value,
  unit,
  onHold,
}: {
  label: ReactNode
  /** Its letter in the formula, as TeX — the same column the sliders use. */
  symbol?: string
  /**
   * What that letter is called, for the tooltip on it — `"mu"`, `"delta t"`,
   * `"sigma, the sum of"`. A learner who cannot say a symbol cannot ask about
   * it; falling back to the row's own words is better than nothing but only
   * repeats what is already beside them.
   */
  symbolName?: string
  /** The colour the thing it acts on is drawn in, so row and figure agree. */
  tone?: Tone
  /**
   * What holding it applies, shown where a slider shows its value — a button
   * that says "push" and a figure that says "4 N" are two things to connect,
   * and the connection is free if the row carries the number.
   */
  value?: number | string
  unit?: string
  onHold: (held: boolean) => void
}) {
  const [held, setHeld] = useState(false)

  // Pointer down and the key that repeats under it can both arrive before a
  // render commits, so what is actually held lives in a ref and the state is
  // only what gets drawn.
  const holding = useRef(false)

  const press = () => {
    if (holding.current) return
    holding.current = true
    setHeld(true)
    onHold(true)
  }

  const release = () => {
    if (!holding.current) return
    holding.current = false
    setHeld(false)
    onHold(false)
  }

  const shown =
    value === undefined
      ? null
      : `${typeof value === "number" ? formatNumber(value) : value}${unit ? ` ${unit}` : ""}`

  return (
    <button
      type="button"
      aria-pressed={held}
      onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
        event.preventDefault()
        press()
        // Captured after the press, so a pointer the browser will not hand over
        // costs the hold nothing: a strip that pressed only when capture
        // succeeded would be a strip that sometimes does not press.
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onKeyDown={(event) => {
        if (event.key !== " " && event.key !== "Enter") return
        event.preventDefault()
        if (!event.repeat) press()
      }}
      onKeyUp={(event) => {
        if (event.key === " " || event.key === "Enter") release()
      }}
      onBlur={release}
      className={cn(
        STRIP,
        "w-full cursor-pointer touch-none",
        "transition-colors duration-150 hover:bg-foreground/[0.09]"
      )}
    >
      <span
        aria-hidden
        className={cn(
          "absolute inset-y-0 left-0 w-full origin-left bg-foreground/[0.16]",
          "transition-[scale,opacity] duration-300 ease-[cubic-bezier(0.34,1.3,0.64,1)]",
          held ? "scale-x-100 opacity-100" : "scale-x-0 opacity-0"
        )}
      />

      <StripLabel
        symbol={symbol}
        symbolName={symbolName}
        tone={tone}
        centered={shown === null}
      >
        {label}
      </StripLabel>
      {shown === null ? null : <StripValue active={held}>{shown}</StripValue>}
    </button>
  )
}

/**
 * A strip you press once: step, reset, fire.
 *
 * `Hold`'s momentary sibling, and the distinction is the teaching one — a hold
 * is a force applied for as long as you apply it, a press is an event. So the
 * fill does not stay: it floods the strip and drains, which reads as "that
 * happened" where a lingering highlight would read as "that is on".
 *
 * `disabled` is the honest way to say a step is not available — a control that
 * silently does nothing is one the learner concludes is broken.
 */
export function Press({
  label,
  symbol,
  symbolName,
  tone,
  value,
  unit,
  disabled,
  onPress,
}: {
  label: ReactNode
  /** Its letter in the formula, as TeX — the same column the sliders use. */
  symbol?: string
  /**
   * What that letter is called, for the tooltip on it — `"mu"`, `"delta t"`,
   * `"sigma, the sum of"`. A learner who cannot say a symbol cannot ask about
   * it; falling back to the row's own words is better than nothing but only
   * repeats what is already beside them.
   */
  symbolName?: string
  /** The colour the thing it acts on is drawn in, so row and figure agree. */
  tone?: Tone
  /** What one press is worth, shown where a slider shows its value. */
  value?: number | string
  unit?: string
  disabled?: boolean
  onPress: () => void
}) {
  // Counts presses rather than tracking a boolean: the flood is keyed on it, so
  // a second press mid-drain restarts the animation instead of being swallowed
  // by a state that was already `true`. Back to zero when the drain finishes,
  // which is what takes the flood off the strip — an exit animation leaves the
  // element at its own opacity once it stops running, so a strip that relied on
  // the animation to end holding it would stay lit for good.
  const [presses, setPresses] = useState(0)

  const shown =
    value === undefined
      ? null
      : `${typeof value === "number" ? formatNumber(value) : value}${unit ? ` ${unit}` : ""}`

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        setPresses((count) => count + 1)
        onPress()
      }}
      className={cn(
        STRIP,
        "w-full",
        disabled
          ? "cursor-not-allowed opacity-40"
          : "cursor-pointer transition-colors duration-150 hover:bg-foreground/[0.09]"
      )}
    >
      {presses === 0 ? null : (
        <span
          key={presses}
          aria-hidden
          onAnimationEnd={() => setPresses(0)}
          className={cn(
            "absolute inset-0 bg-foreground/[0.16]",
            // `fill-mode-forwards` or the flood snaps back to full strength the
            // instant the animation ends and holds there until React unmounts
            // it — one frame of the strip lighting up again on its way out,
            // which reads as the button glitching rather than draining.
            "animate-out duration-500 ease-out fill-mode-forwards fade-out"
          )}
        />
      )}

      <StripLabel
        symbol={symbol}
        symbolName={symbolName}
        tone={tone}
        centered={shown === null}
      >
        {label}
      </StripLabel>
      {shown === null ? null : <StripValue active={false}>{shown}</StripValue>}
    </button>
  )
}

export interface ChoiceOption<T extends string> {
  value: T
  label: ReactNode
  /**
   * The colour of the thing this option picks — any CSS colour, so
   * `"var(--material-ice)"` is the same ink the figure draws the ice in.
   *
   * Given one, the chosen segment takes it instead of the neutral fill, and
   * choosing a floor is then the same gesture as watching it change. Mixed down
   * rather than used flat: a strip in a saturated colour would be the loudest
   * thing in a panel whose job is to be read.
   */
  tint?: string
}

/**
 * A strip that is one of N: a direction, a surface, a point of view.
 *
 * The options are all on screen and the chosen one is filled, rather than one
 * button that says what pressing it would do. "Reverse the current" tells the
 * learner nothing about which way it is flowing now, and a figure they have to
 * consult to find out is a figure answering a question its own panel asked. Two
 * options is the toggle case and needs no separate control — a toggle is a
 * choice between two things, and shipping both would be shipping the same
 * component twice.
 *
 * The fill slides between segments rather than cutting, because that is the
 * cheapest possible statement that this is one quantity taking another value
 * and not two independent lights.
 */
export function Choice<T extends string>({
  label,
  symbol,
  symbolName,
  tone,
  options,
  value,
  onChange,
}: {
  /** Optional: self-describing options in a narrow panel do without one. */
  label?: ReactNode
  /** Its letter in the formula, as TeX — the same column the sliders use. */
  symbol?: string
  /**
   * What that letter is called, for the tooltip on it — `"mu"`, `"delta t"`,
   * `"sigma, the sum of"`. A learner who cannot say a symbol cannot ask about
   * it; falling back to the row's own words is better than nothing but only
   * repeats what is already beside them.
   */
  symbolName?: string
  /** The colour the thing it selects is drawn in, so row and figure agree. */
  tone?: Tone
  options: ChoiceOption<T>[]
  value: T
  onChange: (value: T) => void
}) {
  const index = Math.max(
    0,
    options.findIndex((option) => option.value === value)
  )
  const tint = options[index]?.tint

  return (
    <div className={cn(STRIP, "gap-2")}>
      {label === undefined ? null : (
        <StripLabel symbol={symbol} symbolName={symbolName} tone={tone}>
          {label}
        </StripLabel>
      )}

      <div
        role="radiogroup"
        className="relative mx-1 grid h-7 min-w-0 flex-1 auto-cols-fr grid-flow-col"
      >
        <span
          aria-hidden
          className={cn(
            "absolute inset-y-0 rounded-md",
            tint ? undefined : "bg-foreground/[0.16]",
            "transition-[left,background-color] duration-300 ease-[cubic-bezier(0.34,1.3,0.64,1)]"
          )}
          style={{
            left: `${(index * 100) / options.length}%`,
            width: `${100 / options.length}%`,
            background: tint
              ? `color-mix(in oklab, ${tint} 32%, transparent)`
              : undefined,
          }}
        />

        {options.map((option) => {
          const chosen = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={chosen}
              onClick={() => onChange(option.value)}
              className={cn(
                "relative cursor-pointer truncate rounded-md px-2 transition-colors duration-150",
                "outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                chosen
                  ? tone
                    ? TONE[tone]
                    : "text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {option.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/**
 * Strips side by side in a card that otherwise stacks them.
 *
 * For the case where two controls are one choice — push or brake, faster or
 * slower — and stacking them would say they are two unrelated settings that
 * happen to be adjacent.
 */
export function Row({ children }: { children: ReactNode }) {
  return <div className="grid auto-cols-fr grid-flow-col gap-1">{children}</div>
}

/**
 * Whether the formulas in this card are showing their letters or their numbers.
 *
 * Shared across the card rather than kept per row, because the substitution is
 * the whole point and it is only worth watching in both places at once: two
 * accelerations that read `F/m` and `F/m` say nothing, and the same two reading
 * `10.0/1.0` and `10.0/3.0` are the lesson.
 */
const FilledFormulas = createContext<[boolean, () => void] | null>(null)

/** Falls back to switching alone, for a readout used outside a card. */
function useFilledFormulas(): [boolean, () => void] {
  const shared = useContext(FilledFormulas)
  const [own, setOwn] = useState(false)
  return shared ?? [own, () => setOwn((state) => !state)]
}

/** Groups controls so they read as one unit with the figure above them. */
export function Controls({ children }: { children: ReactNode }) {
  const [filled, setFilled] = useState(false)
  const shared = useMemo<[boolean, () => void]>(
    () => [filled, () => setFilled((state) => !state)],
    [filled]
  )

  return (
    <FilledFormulas.Provider value={shared}>
      {/* Long enough that reading down the column does not set off a trail of
          popups, short enough that a letter you stopped on answers at once. */}
      <TooltipProvider delay={350}>
        {/* The app's cards are a fill and nothing else, but a figure's controls
            sit inside artwork rather than on a page, so this one draws its own
            edge — the same one the rest of the kit draws. */}
        <Card
          size="sm"
          className="mt-3 flex flex-col gap-1 rounded-lg px-2 py-2 ring-1 ring-foreground/10"
        >
          {children}
        </Card>
      </TooltipProvider>
    </FilledFormulas.Provider>
  )
}

/**
 * The relation a readout is, in letters or in the numbers currently in them.
 *
 * A formula printed once is a claim; the same formula with this frame's values
 * dropped into it is the claim being checked, and the learner doing the
 * dropping-in by hand is exactly the step that stops them ever checking. So it
 * is a switch: the letters say what is being computed, one tap says what it is
 * being computed *from*, and the answer has been sitting on the right the whole
 * time.
 */
function Formula({ formula, numbers }: { formula: string; numbers?: string }) {
  const [filled, toggle] = useFilledFormulas()

  if (!numbers) {
    return (
      <span className="text-foreground/60">
        <Tex>{formula}</Tex>
      </span>
    )
  }

  return (
    <button
      type="button"
      onClick={toggle}
      title={filled ? "Show the letters" : "Fill in the values"}
      // Underlined with a border rather than with `underline`: KaTeX lays its
      // glyphs out in inline-block boxes, and text-decoration does not cross
      // into one, so the utility draws nothing at all here.
      className={cn(
        "rounded-sm border-b border-dotted border-current px-0.5",
        "text-foreground/60 transition-colors hover:text-foreground",
        "outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
      )}
    >
      <Tex>{filled ? numbers : formula}</Tex>
    </button>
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
  symbol,
  symbolName,
  tone,
  formula,
  numbers,
  value,
  unit,
}: {
  label: ReactNode
  /** Its letter in the formula, as TeX — the same column the sliders use. */
  symbol?: string
  /**
   * What that letter is called, for the tooltip on it — `"mu"`, `"delta t"`,
   * `"sigma, the sum of"`. A learner who cannot say a symbol cannot ask about
   * it; falling back to the row's own words is better than nothing but only
   * repeats what is already beside them.
   */
  symbolName?: string
  /** The colour this quantity is drawn in, so the row and the figure agree. */
  tone?: Tone
  /** What it is made of, as TeX, continuing from the symbol: `"= F/m"`. */
  formula?: string
  /**
   * The same relation with this frame's values in it: `"= 10.0/3.0"`. Given
   * one, the formula becomes a switch between the two. TeX, so a number wide
   * enough to be grouped wants `\\text{}` around it.
   */
  numbers?: string
  value: string | number
  unit?: string
}) {
  return (
    <div className="mt-1 flex justify-between gap-3 border-t px-2.5 pt-2">
      {/* The formula wraps under a cramped row rather than squeezing it, but
          the letter and the words it names never come apart. */}
      <span
        className={cn(
          "flex flex-wrap items-center gap-x-1.5 gap-y-0.5",
          tone ? TONE[tone] : "text-muted-foreground"
        )}
      >
        <span className="flex items-center gap-1.5">
          {symbol === undefined ? null : (
            <FormulaSymbol
              symbol={symbol}
              tone={tone}
              says={symbolName}
              describes={typeof label === "string" ? label : undefined}
            />
          )}
          {label}
        </span>
        {formula ? <Formula formula={formula} numbers={numbers} /> : null}
      </span>
      <strong className="shrink-0 tabular-nums">
        {typeof value === "number" ? formatNumber(value) : value}
        {unit ? <span className="text-muted-foreground"> {unit}</span> : null}
      </strong>
    </div>
  )
}
