import { useEffect, useRef, useState } from "react"
import { PauseIcon, PlayIcon } from "@phosphor-icons/react"
import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"
import { TextMorph } from "torph/react"
import { type Box, claim, inked } from "./draw.ts"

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
  /**
   * The end of the ramp the current surface can carry, so a figure with two of
   * something has a second blue that is legible and unmistakable in both
   * themes. `chart1` and this one are the pair to reach for; the numbered steps
   * either side of them go faint on one surface or the other.
   */
  chartContrast: string
  /**
   * Any other custom property, resolved the same way — `--material-ice`, or
   * whatever ink a figure has defined for itself in `styles.css`.
   *
   * The palette proper stays the design system's; this is the door out of it
   * for a colour that is about the subject rather than about the interface,
   * without an artifact having to reimplement the resolving that canvases need
   * and CSS variables do not survive.
   */
  ink: (token: string) => string
}

/** The palette entries that are colours, as opposed to the resolver. */
type Ink = Exclude<keyof Palette, "ink">

const TOKENS: Record<Ink, string> = {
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
  chartContrast: "--chart-contrast",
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
  const read = (token: string) => style.getPropertyValue(token).trim() || "#888"

  // Kept, because `ink` is called from inside the frame loop and reading a
  // computed style is a question for the browser rather than a lookup. A
  // palette is thrown away and rebuilt whenever the theme changes, so nothing
  // here outlives the values it cached.
  const resolved = new Map<string, string>()

  const out = {
    ink: (token: string) => {
      const known = resolved.get(token)
      if (known !== undefined) return known
      const value = read(token)
      resolved.set(token, value)
      return value
    },
  } as Palette

  for (const [key, token] of Object.entries(TOKENS)) {
    out[key as Ink] = read(token)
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
  chart4: "bg-chart-4",
  chart5: "bg-chart-5",
  chartContrast: "bg-chart-contrast",
  thermalHot: "bg-thermal-hot",
  thermalCold: "bg-thermal-cold",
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
   * What the scene is doing right now, in words — "coasting", "the floor is
   * cancelling the push exactly".
   *
   * A sentence is type, and type belongs in the DOM: painted onto the canvas it
   * misses the app's font stack, its hinting and its smoothing, and lands as
   * the one thing on screen that looks like it came from a different program.
   * Set through here it sits in the frame in the legend's own type, crossfading
   * when it changes, and reads as the figure narrating itself.
   *
   * For a number pinned to a thing in the picture, this is the wrong tool —
   * that is `tag`, `arrow`'s label or `dimension`, all of which have to travel
   * with what they name.
   */
  status?: string
  /**
   * Called each frame with a cleared, DPR-scaled context, the picture's size
   * and its chrome, the clock, and the resolved theme palette.
   */
  draw: (
    ctx: CanvasRenderingContext2D,
    picture: Picture,
    clock: Clock,
    palette: Palette
  ) => void
  /**
   * Whether the figure moves on its own.
   *
   * True — the default, because nearly every figure here does — puts a
   * play/pause button on the canvas, so a learner can stop the motion and read
   * the arrows instead of chasing them. A figure that only redraws when a
   * slider moves should set this false: a pause button on a still picture is a
   * control that does nothing.
   */
  animated?: boolean
  className?: string
}

/**
 * The picture's size in CSS pixels, and how much of its edges the canvas's own
 * chrome is standing on.
 *
 * The legend, the play button and the status line are real DOM laid over the
 * drawing, so the top and bottom strips of the canvas are only half the figure's
 * to use. `chrome` is those strips measured rather than guessed — which is the
 * whole point of it: a clearance an artifact picked by eye on a laptop is wrong
 * the moment the panel narrows to a phone and a one-line legend wraps to two,
 * and what it costs is the figure's own annotations printed through it.
 *
 * Lay anything with words in it out against these. The drawing itself can
 * happily run underneath — a road or a floor passing behind the legend reads as
 * a picture the chrome is resting on, and looks better for it. Labels need no
 * help at all: `tag` and `arrow` step their text off the chrome by themselves.
 */
export interface Picture {
  w: number
  h: number
  chrome: { top: number; bottom: number }
}

/**
 * The most a figure may spill past the panel it asked for, on each edge.
 *
 * There to keep a genuine mistake — a scene laid out for twice the height it
 * was given — from quietly turning into an enormous canvas nobody asked for.
 * Past this the drawing does get cropped, which is then the right outcome: it
 * is no longer a figure that overshot, it is one in the wrong panel.
 */
const BLEED_LIMIT = 96

/** Honoured on mount: a figure that moves on its own starts still instead. */
const prefersReducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches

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
 * The figure's own account of what it is doing.
 *
 * Set in the frame, at the same inset and in the same type as the legend, so
 * the two read as one piece of chrome the picture carries rather than as two
 * labels that happened to land on it. Bottom left, because the legend has the
 * top left, the play button the top right, and a sentence reads from the left
 * edge or not at all.
 *
 * The words morph rather than crossfade, and the difference is what the learner
 * is asked to notice: a fade says "some other sentence now", where a morph
 * leaves the shared words sitting still and moves only what actually changed —
 * which in a line like "coasting at 3.0 m/s" is the one number that just moved.
 * `torph` does it per grapheme and honours reduced motion on its own.
 */
function Status({
  text,
  ref,
}: {
  text: string
  ref: React.Ref<HTMLDivElement>
}) {
  // The type sits on the pill rather than on the morph: `torph` lays its own
  // root out inline-block, and an inline-block in a box with no line-height of
  // its own gets a line box sized for the page's font rather than for this
  // one's — a pill half again as tall as the words in it.
  return (
    <div
      ref={ref}
      className="pointer-events-none absolute bottom-2 left-2 max-w-[calc(100%-1rem)] rounded-md bg-card/80 px-1.5 py-1 text-[11px] leading-none text-muted-foreground backdrop-blur-sm"
    >
      <TextMorph duration={260}>{text}</TextMorph>
    </div>
  )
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
  status,
  draw,
  animated = true,
  className,
}: CanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  const drawRef = useRef(draw)
  drawRef.current = draw

  // The chrome, so the frame loop can measure where it ended up. Which edge
  // each piece is pinned to is known here and nowhere else, so it is recorded
  // here rather than guessed from the numbers further down.
  const legendRef = useRef<HTMLDivElement>(null)
  const statusRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  const [playing, setPlaying] = useState(
    () => !animated || !prefersReducedMotion()
  )

  // Room the frame loop found the drawing needed beyond its panel. The chrome
  // is pinned to the panel rather than to the element, so the figure's own
  // account of where the legend is does not move when the element grows —
  // which is what stops a figure laid out against it from chasing its own tail.
  const [bleed, setBleed] = useState({ top: 0, bottom: 0 })

  // Read inside the frame loop, which is set up once and outlives any render.
  const playingRef = useRef(playing)
  playingRef.current = playing

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    let handle = 0
    let elapsed = 0
    let previous: number | null = null
    let palette = readPalette(canvas)

    // The `draw` that produced the frame currently on screen. While paused, a
    // new closure is the only signal that anything changed — the learner moved
    // a slider — so it is what says the picture has to be painted again.
    let painted: CanvasProps["draw"] | null = null

    // The `draw` that has already been reported as throwing, so a figure with a
    // mistake in it says so once rather than sixty times a second.
    let broken: CanvasProps["draw"] | null = null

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

    // How far the drawing has been found to run past the panel it asked for,
    // above and below. See `bleed` below for why the element grows instead of
    // the figure being cropped.
    let over = { top: 0, bottom: 0 }

    const resize = () => {
      const dpr = window.devicePixelRatio || 1
      const w = width ?? available()
      const tall = height + over.top + over.bottom
      canvas.style.width = `${w}px`
      canvas.style.height = `${tall}px`
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(tall * dpr)
      // The picture keeps its own origin: `draw` is handed the panel it asked
      // for whatever the element has grown to, so a figure cannot lay itself
      // out against the room it was given for spilling over and spill further.
      ctx.setTransform(dpr, 0, 0, dpr, 0, over.top * dpr)
      return { w, h: height }
    }

    /**
     * Where the chrome is sitting, in the coordinates `draw` works in.
     *
     * Measured every frame rather than watched: these are three reads of a
     * layout nothing in the loop dirties, and the alternative — observers on
     * elements that come and go with the props — is a great deal of machinery
     * to arrive at the same numbers a frame later than they were true.
     */
    const chrome = () => {
      const base = canvas.getBoundingClientRect()
      const boxes: Box[] = []
      let top = 0
      let bottom = 0

      for (const [element, edge] of [
        [legendRef.current, "top"],
        [buttonRef.current, "top"],
        [statusRef.current, "bottom"],
      ] as const) {
        if (!element) continue
        const rect = element.getBoundingClientRect()
        const box = {
          left: rect.left - base.left,
          top: rect.top - base.top - over.top,
          right: rect.right - base.left,
          bottom: rect.bottom - base.top - over.top,
        }
        boxes.push(box)
        if (edge === "top") top = Math.max(top, box.bottom)
        else bottom = Math.max(bottom, size.h - box.top)
      }

      return { boxes, inset: { top, bottom } }
    }

    let size = resize()
    const observer = new ResizeObserver(() => {
      // Growing the canvas makes its parent taller, which lands back here — so
      // only a change of width counts as a new layout, and only a new layout
      // throws away what the last one learned about where the figure spills.
      if ((width ?? available()) !== size.w) over = { top: 0, bottom: 0 }
      size = resize()
      painted = null
    })
    if (canvas.parentElement) observer.observe(canvas.parentElement)

    // Follow the app's theme toggle, which swaps the `dark` class.
    const themeWatcher = new MutationObserver(() => {
      palette = readPalette(canvas)
      painted = null
    })
    themeWatcher.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    })

    const tick = (now: number) => {
      // Capped at ~three frames: a tab that was in the background for a minute
      // would otherwise hand every integrator one enormous step.
      const step =
        previous === null ? 0 : Math.min((now - previous) / 1000, 0.05)
      previous = now

      // Paused figures still redraw — a slider moved while the motion is
      // stopped has to show — but time does not pass: `elapsed` holds and every
      // integrator is handed a zero step, so the scene stays exactly where the
      // learner stopped it while they change what it is made of.
      const running = playingRef.current
      if (!running && painted === drawRef.current) {
        handle = requestAnimationFrame(tick)
        return
      }
      if (running) elapsed += step
      painted = drawRef.current

      const overlay = chrome()
      claim(canvas, overlay.boxes)

      ctx.clearRect(-1, -over.top, size.w + 2, size.h + over.top + over.bottom)
      try {
        drawRef.current(
          ctx,
          { ...size, chrome: overlay.inset },
          { elapsed, delta: running ? step : 0 },
          palette
        )
      } catch (thrown) {
        // A figure that throws must not take the loop down with it: the author
        // is mid-edit, the next save is the fix, and a dead loop means the
        // canvas stays blank through it and the fix looks like it did nothing.
        // Once per broken version, so the console still says what happened.
        if (broken !== drawRef.current) {
          broken = drawRef.current
          console.error("artifact draw failed", thrown)
        }
      }

      // What the figure actually drew, against the panel it asked for. A cart
      // taller than the space above its own baseline, an arrow that overshoots
      // — the drawing is worth more than the exact height, so the element takes
      // the difference and the figure arrives whole.
      const drawn = inked(canvas)
      if (drawn) {
        const wanted = {
          top: Math.min(BLEED_LIMIT, Math.max(0, Math.ceil(-drawn.top))),
          bottom: Math.min(
            BLEED_LIMIT,
            Math.max(0, Math.ceil(drawn.bottom - size.h))
          ),
        }
        if (wanted.top !== over.top || wanted.bottom !== over.bottom) {
          over = wanted
          size = resize()
          setBleed(wanted)
          painted = null
        }
      }

      handle = requestAnimationFrame(tick)
    }
    handle = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(handle)
      observer.disconnect()
      themeWatcher.disconnect()
    }
  }, [width, height])

  return (
    <div className="group relative">
      <canvas
        ref={ref}
        className={cn("block w-full rounded-lg border bg-card", className)}
      />

      {/* The panel the figure was given, which is the element less whatever
          room the drawing turned out to need beyond it. Every piece of chrome
          hangs off this rather than off the canvas, so it stays where the
          figure's own layout says it is. */}
      <div
        className="pointer-events-none absolute inset-x-0"
        style={{ top: bleed.top, bottom: bleed.bottom }}
      >
        {/* Opposite the legend, and out of the way until it is wanted: a figure
          that moves is meant to be watched first, and the button is only
          reached for once the learner wants a frame to hold still. Paused, it
          stays put — it is then the only thing saying why nothing is moving. */}
        {animated ? (
          <Button
            ref={buttonRef}
            variant="ghost"
            size="icon-sm"
            aria-label={playing ? "Pause the figure" : "Play the figure"}
            onClick={() => setPlaying((state) => !state)}
            className={cn(
              "pointer-events-auto absolute top-2 right-2 bg-card/80 text-muted-foreground backdrop-blur-sm transition-opacity",
              "hover:text-foreground focus-visible:opacity-100",
              playing ? "opacity-0 group-hover:opacity-100" : "opacity-100"
            )}
          >
            {/* keyed so the glyph turns over rather than swapping in place */}
            <span
              key={String(playing)}
              className="animate-in duration-200 ease-out zoom-in-75 fade-in"
            >
              {playing ? (
                <PauseIcon weight="fill" />
              ) : (
                <PlayIcon weight="fill" />
              )}
            </span>
          </Button>
        ) : null}

        {legend?.length ? (
          // The tinted backing is invisible on a figure that draws on the card's
          // own surface, and is the only thing keeping the labels readable on one
          // that fills the frame edge to edge.
          <div
            ref={legendRef}
            className="absolute top-2 left-2 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-card/80 px-1.5 py-1 backdrop-blur-sm"
          >
            {legend.map((item) => (
              <span
                key={item.label}
                className="flex items-center gap-1.5 text-[11px] leading-none text-muted-foreground"
              >
                <span
                  className={cn(
                    "size-2 shrink-0 rounded-[2px]",
                    SWATCH[item.swatch]
                  )}
                />
                {item.label}
              </span>
            ))}
          </div>
        ) : null}

        {status ? <Status ref={statusRef} text={status} /> : null}
      </div>
    </div>
  )
}
