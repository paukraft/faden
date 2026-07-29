/**
 * The marks a figure makes, whatever it is a figure of.
 *
 * Everything here is about *how* something is drawn rather than *what* is being
 * drawn: a quantity pointing somewhere, a quantity flowing somewhere, a span
 * being measured, a number pinned to a thing, a label that knows to step off
 * whatever is already there. None of it knows any subject, and none of it
 * should — a course on orbital mechanics and a course on how a bill becomes law
 * both need an arrow that carries its own number, and neither should be writing
 * one.
 *
 * The things a scene is *of* live in `sprites.ts`. When you catch yourself
 * about to add a mark here that only makes sense for one subject, that is the
 * file it wants.
 */

/**
 * How loudly a mark is drawn, as a share of its own colour.
 *
 * The hardest thing to get right by eye is not which colour something is but
 * how much of it there should be, and it is where a figure most often stops
 * looking like the rest of the app: an outlined, tinted, softly glowing box
 * reads as a different program from a road drawn as a band of six-percent grey.
 * So the answer is made once, here, and every figure spends it through `fade`.
 *
 * The rule underneath it: a picture has ground and it has subject. Ground is
 * the big shapes the drawing happens *on* — a road, a tank, a chart's plotting
 * area, a timeline's spine. Ground is never outlined and never lit; it is a
 * wash you could mistake for the card it sits on, and it is supposed to be.
 * Subject is what the learner is meant to look at, and it is the only thing
 * allowed to be dark, saturated or edged.
 *
 * Getting this backwards is the single commonest way a figure ends up ugly, and
 * it never announces itself: every individual choice looked reasonable.
 */
export const WEIGHT = {
  /** Big shapes the drawing sits on. No outline, no glow, no exceptions. */
  ground: 0.15,
  /** Structure that has to be findable but not read: a hairline, a gridline. */
  detail: 0.4,
  /** What the figure is about, and what a learner's eye should land on first. */
  subject: 0.85,
} as const

/**
 * How far a vector's label sits off its shaft, how much further along the shaft
 * it slides as that shaft steepens, and how steep counts as fully steep.
 */
const LABEL_GAP = 7
const LABEL_ALONG = 0.5
const LABEL_SLIDE = 0.22
const LABEL_STEEP = 0.35

/**
 * Where an arrow's label goes, which comes down to which end of the arrow has
 * a cart on it — something only the figure knows.
 *
 * `"alongside"` for an arrow that ends at the thing it acts on: the label keeps
 * to the shaft, which is the only clear ground such an arrow has. `"ahead"` for
 * one that leaves the thing it belongs to, where the shaft is half over
 * bodywork and the open canvas is out past the tip.
 */
export type LabelAt = "alongside" | "ahead"

/**
 * A filled arrow from one point to another, head scaled to the shaft.
 *
 * `label` is how big it is — "10.0 N", "7.2 m/s²" — and an arrow that has a
 * number should carry it. An unlabelled vector can only be read against the
 * other arrows in the picture, so the learner gets "longer than it was" and has
 * to go hunting in the panel for how much longer; with the quantity written on
 * it, the figure answers on its own and the panel becomes the confirmation.
 *
 * Where it goes is `labelAt`, and every placement below is stated relative to
 * the arrow rather than to the screen — so a vector that spins keeps its label
 * swinging round with it instead of jumping from side to side.
 *
 * Both placements are continuous in the arrow's direction: no thresholds, no
 * "above if flat, beside if steep". A label is positioned by its own left edge
 * and the share of it that sits behind the anchor is a ratio the direction
 * moves smoothly, so what would be a switch between two anchorings is a slide
 * between them. Turn a vector slowly and its number glides round with it.
 */
export function arrow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  width = 2,
  label?: string,
  labelAt: LabelAt = "alongside"
) {
  const length = Math.hypot(x2 - x1, y2 - y1)
  if (length < 1) return

  const angle = Math.atan2(y2 - y1, x2 - x1)
  const head = Math.min(9, length * 0.45)

  const reach = Math.max(head, width / 2)
  ink(
    ctx,
    Math.min(x1, x2) - reach,
    Math.min(y1, y2) - reach,
    Math.max(x1, x2) + reach,
    Math.max(y1, y2) + reach
  )

  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = width
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()

  ctx.beginPath()
  ctx.moveTo(x2, y2)
  ctx.lineTo(
    x2 - head * Math.cos(angle - 0.42),
    y2 - head * Math.sin(angle - 0.42)
  )
  ctx.lineTo(
    x2 - head * Math.cos(angle + 0.42),
    y2 - head * Math.sin(angle + 0.42)
  )
  ctx.closePath()
  ctx.fill()

  if (label === undefined) return

  const dx = (x2 - x1) / length
  const dy = (y2 - y1) / length
  const span = labelWidth(ctx, label)

  // Ahead: sat off the tip and running on the way the arrow was already going,
  // so the arrow and its number read as one gesture.
  //
  // How much of the label sits behind that point is the arrow's own horizontal
  // direction, rescaled from −1…1 to 1…0: pointing right it starts at the tip
  // and runs right, pointing left it ends there, and straight up or down it
  // hangs off the tip evenly — because there is no room to run on, a line of
  // type being far wider than it is tall. Every angle between is a share of the
  // two, which is what makes a rotating vector's label travel rather than flip.
  if (labelAt === "ahead") {
    const ahead = x2 + dx * LABEL_GAP - span * ((1 - dx) / 2)

    // Past the tip is open canvas until it is not: an arrow that reaches the
    // edge of the picture has nothing out in front of it, and a label slid back
    // into the frame would come to rest on the shaft it belongs to. So it gives
    // up the spot rather than the clearance and takes the one beside the arrow
    // below, which is off the line by construction.
    if (fitsAcross(ctx, ahead, span)) {
      tag(
        ctx,
        label,
        ahead,
        // Half a line of clearance folded in by how vertical the arrow is,
        // since that is exactly when the label is under the tip rather than
        // beside it.
        y2 + dy * (LABEL_GAP + 3 * Math.abs(dy)),
        color
      )
      return
    }
  }

  // Alongside: on the shaft, because an arrow that ends at the thing it acts on
  // has no clear ground past its head.
  //
  // Flat, the label lies across the middle of the shaft, above or below it.
  // Steepening, it slides up toward the head — the end pointing into open
  // canvas — and swings out to the left-hand side, where it grows away from the
  // line so that every character clears it by more than the last. `lean` is how
  // far through that move the shaft's slope has taken it, and it drives the
  // anchor and the share of the label behind it together, so the two arrive as
  // one motion.
  const lean = Math.max(-1, Math.min(1, dy / LABEL_STEEP))
  const along = LABEL_ALONG + LABEL_SLIDE * Math.abs(lean)
  tag(
    ctx,
    label,
    x1 +
      (x2 - x1) * along +
      dy * LABEL_GAP * Math.abs(lean) -
      span * ((1 - lean) / 2),
    y1 + (y2 - y1) * along - dx * (LABEL_GAP + 3) * (1 - Math.abs(lean)),
    color
  )
}

/**
 * The same ink, quieter.
 *
 * `globalAlpha` is the usual way to do this and it is the wrong one wherever the
 * colour is being handed to something else: a primitive that sets its own alpha
 * — every one below does — overwrites it rather than multiplying, so a figure
 * that wants a whole stream at half strength cannot say so from the outside. A
 * colour carrying its own alpha composes instead, because the two do multiply.
 *
 * The theme's inks are hex, which is what this understands; anything else is
 * mixed toward transparent, which is the same answer by a slower route.
 */
export function fade(color: string, alpha: number): string {
  const level = Math.max(0, Math.min(1, alpha))
  if (level >= 1) return color

  const digits = /^#([0-9a-f]{3,8})$/i.exec(color.trim())?.[1]
  if (digits && (digits.length === 3 || digits.length === 4)) {
    const [r, g, b, a = "f"] = digits
    return fade(`#${r}${r}${g}${g}${b}${b}${a}${a}`, level)
  }
  if (digits && (digits.length === 6 || digits.length === 8)) {
    const channel = (at: number) => Number.parseInt(digits.slice(at, at + 2), 16)
    const own = digits.length === 8 ? channel(6) / 255 : 1
    return `rgba(${channel(0)}, ${channel(2)}, ${channel(4)}, ${own * level})`
  }
  return `color-mix(in srgb, ${color} ${level * 100}%, transparent)`
}

/**
 * A stream of something on its way somewhere: a conduit of a given width, with
 * capsules travelling down it.
 *
 * The width is *how much*, which is what separates it from `arrow`. A stream
 * that splits draws its parts at widths that add up to the one they came from,
 * so "most of it is dumped" is read off the picture rather than taken from the
 * caption — and a share that goes to zero leaves nothing behind, which is a
 * thing a vector of dwindling length can never quite say.
 *
 * `phase` is *how fast*, in pixels travelled, and the caller integrates it:
 * `phase += rate * delta`. Computed from `elapsed` instead, a rate the learner
 * moves would rewrite where every capsule has been since the figure loaded and
 * the whole stream would jump.
 *
 * Unlabelled on purpose. What the stream is worth belongs beside the stream,
 * and only the figure knows which of its two sides is free — so the artifact
 * places its own `tag` and gets `tag`'s stepping-off for nothing.
 */
export function flow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  color: string,
  phase: number
) {
  const length = Math.hypot(x2 - x1, y2 - y1)
  // A stream worth nothing draws nothing: an outlet that has closed should look
  // closed, not like a hairline that is still trickling.
  if (length < 2 || width < 0.6) return

  const dx = (x2 - x1) / length
  const dy = (y2 - y1) / length
  const head = Math.min(length, Math.max(6, width))
  const reach = Math.max(width, head)
  ink(
    ctx,
    Math.min(x1, x2) - reach,
    Math.min(y1, y2) - reach,
    Math.max(x1, x2) + reach,
    Math.max(y1, y2) + reach
  )

  const shaftX = x2 - dx * head
  const shaftY = y2 - dy * head

  ctx.save()
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineCap = "butt"

  // The pipe: laid down near the weight the theme's own border grey is, because
  // a shape this big is ground rather than subject — the same call a road or a
  // floor makes. It still has to carry the width legibly, though, since the
  // width is the quantity; what travels through it says the rate.
  ctx.globalAlpha = 0.18
  ctx.lineWidth = width
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(shaftX, shaftY)
  ctx.stroke()

  ctx.globalAlpha = 0.32
  ctx.beginPath()
  ctx.moveTo(x2, y2)
  ctx.lineTo(shaftX - dy * head * 0.75, shaftY + dx * head * 0.75)
  ctx.lineTo(shaftX + dy * head * 0.75, shaftY - dx * head * 0.75)
  ctx.closePath()
  ctx.fill()

  // What is actually moving, and so what says the stream has a direction and a
  // rate rather than merely a size.
  //
  // Only the thickness answers to the width; the length of each mark is fixed.
  // Scaling both is the obvious thing and it lies: ink area then grows as the
  // square of the quantity, so a stream carrying 100 against one carrying 38
  // arrives at the eye looking like seven to one. Held to one dimension, what
  // the reader compares is proportional to what is being compared.
  ctx.globalAlpha = 0.8
  ctx.lineCap = "round"
  ctx.lineWidth = Math.max(1.5, width * 0.5)
  ctx.setLineDash([5, 11])
  ctx.lineDashOffset = -phase
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(shaftX, shaftY)
  ctx.stroke()
  ctx.restore()
}

/**
 * A measured span: ticked at both ends, labelled above the middle.
 *
 * What it buys is a figure whose distances are readable rather than relative —
 * "the heavy one got a third of the way" is an impression, and "the track is
 * 10 m" turns it into a number the learner can check against the readouts.
 *
 * The label rides above the line rather than in a break in it: a span in a
 * 27rem panel can be short enough that the break eats the whole line.
 */
export function dimension(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  label: string,
  color: string
) {
  ink(ctx, x1, y - 4, x2, y + 4)

  ctx.strokeStyle = color
  ctx.lineWidth = 1
  ctx.beginPath()
  for (const x of [x1, x2]) {
    ctx.moveTo(x, y - 4)
    ctx.lineTo(x, y + 4)
  }
  ctx.moveTo(x1, y)
  ctx.lineTo(x2, y)
  ctx.stroke()

  tag(ctx, label, (x1 + x2) / 2, y - 10, color, "center")
}

/**
 * A short caption drawn on the canvas, in the app's own type.
 *
 * `textBaseline: "middle"` on purpose — labels get positioned against the thing
 * they name, and a baseline-aligned label sits visibly too low next to a dot.
 */
export function tag(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  align: CanvasTextAlign = "left"
) {
  ctx.fillStyle = color
  ctx.font = TAG_FONT
  ctx.textAlign = align
  ctx.textBaseline = "middle"

  const span = labelWidth(ctx, text)
  const spot = place(ctx, x, y, span, align)
  ctx.fillText(text, spot.x, spot.y)

  const box = {
    left: spot.left,
    top: spot.y - TAG_SIZE / 2,
    right: spot.left + span,
    bottom: spot.y + TAG_SIZE / 2,
  }
  ink(ctx, box.left, box.top, box.right, box.bottom)

  // Where it landed is now taken, so the next label in this frame steps off it
  // rather than printing through it. Draw order decides who keeps the spot,
  // which is the right way round: what a figure draws first is what it cares
  // most about placing exactly.
  claimed(ctx)?.push(box)
}

/** Breathing room between a label and the edge of the picture. */
const FRAME_MARGIN = 4

/** Clear space kept between a label and whatever it had to step off. */
const CLEARANCE = 3

/**
 * A rectangle of the picture that no label may be printed over, in the same CSS
 * pixels `draw` works in.
 */
export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/**
 * What is already spoken for on each canvas, for the frame being drawn.
 *
 * Two things end up here. The canvas's own chrome — the legend, the play
 * button, the status line — is real DOM sitting over the picture, so a label
 * the frame clamp has just slid inside the canvas can still land under one of
 * them and read as missing, which is worse than overhanging: there is nothing
 * left on screen to say the number was ever there. And every label the kit has
 * already drawn this frame, so two of them cannot occupy the same line of
 * pixels and leave both unreadable.
 *
 * Keyed by canvas rather than passed around, so no artifact has to know any of
 * it exists. `Canvas` refills it from the chrome at the top of every frame.
 */
const taken = new WeakMap<HTMLCanvasElement, Box[]>()

/**
 * Called by `Canvas` before each frame, with the boxes its own chrome occupies.
 * Artifacts never need this.
 */
export function claim(canvas: HTMLCanvasElement, chrome: Box[]) {
  taken.set(canvas, [...chrome])
  drawn.delete(canvas)
}

/**
 * Everything the kit has actually put on each canvas this frame, as one box.
 *
 * A figure asks for a panel of a certain height and then draws whatever it
 * draws; the two are decided in different places and nothing has ever checked
 * that the second fits in the first. When it does not, the part that hangs over
 * the edge is simply gone — a cart with no top, an arrow with no head — and
 * the figure looks broken in a way that says nothing about what went wrong.
 *
 * So the sprites and vectors say where they went, and `Canvas` gives the
 * picture room to bleed rather than cropping it. Only what the kit drew is
 * counted: a figure painting straight onto the context with its own `fillRect`
 * is on its own, which is the usual bargain for stepping outside the kit.
 */
const drawn = new WeakMap<HTMLCanvasElement, Box>()

/**
 * Where a piece of the drawing went. Called by the kit's own primitives, and
 * exported for the kit's other modules rather than for artifacts — it is not in
 * the barrel, because a figure drawing straight onto the context is on its own
 * by design.
 */
export function ink(
  ctx: CanvasRenderingContext2D,
  left: number,
  top: number,
  right: number,
  bottom: number
) {
  const already = drawn.get(ctx.canvas)
  if (!already) {
    drawn.set(ctx.canvas, { left, top, right, bottom })
    return
  }
  already.left = Math.min(already.left, left)
  already.top = Math.min(already.top, top)
  already.right = Math.max(already.right, right)
  already.bottom = Math.max(already.bottom, bottom)
}

/** Called by `Canvas` once the frame is drawn. Artifacts never need this. */
export function inked(canvas: HTMLCanvasElement): Box | null {
  return drawn.get(canvas) ?? null
}

/**
 * Furniture the figure itself parks in the picture — an inset dial, a key, a
 * panel — that the kit's labels should treat the way they treat the legend.
 *
 * A figure whose numbers travel (anything that spins, orbits or bounces) sweeps
 * its labels across the whole frame eventually, so a fixed corner piece is not
 * safe merely by being in a corner. Declare its box once a frame, before the
 * moving parts are drawn, and the labels go round it.
 */
export function keepClear(
  ctx: CanvasRenderingContext2D,
  left: number,
  top: number,
  right: number,
  bottom: number
) {
  claimed(ctx)?.push({ left, top, right, bottom })
}

/** This frame's taken boxes, or `null` on a canvas the kit is not driving. */
function claimed(ctx: CanvasRenderingContext2D): Box[] | null {
  return taken.get(ctx.canvas) ?? null
}

/**
 * The picture's edges in the coordinates the caller is drawing in.
 *
 * Read back off the context's own transform rather than passed in, so every
 * label in the kit gets kept inside the frame without an artifact having to
 * thread the canvas width down to the one call that needs it.
 *
 * `null` for a rotated or skewed context — a figure drawing in a frame of its
 * own has axes the canvas edges are not parallel to, and "inside" is then a
 * question only that figure can answer.
 */
function frame(ctx: CanvasRenderingContext2D) {
  const { a, b, c, d, e, f } = ctx.getTransform()
  if (b !== 0 || c !== 0 || a === 0 || d === 0) return null
  return {
    left: -e / a,
    right: (ctx.canvas.width - e) / a,
    top: -f / d,
    bottom: (ctx.canvas.height - f) / d,
  }
}

/** Whether a label starting here would fit in the picture without being slid. */
function fitsAcross(
  ctx: CanvasRenderingContext2D,
  left: number,
  span: number
): boolean {
  const box = frame(ctx)
  if (!box) return true
  return (
    left >= box.left + FRAME_MARGIN && left + span <= box.right - FRAME_MARGIN
  )
}

/**
 * Where a label actually goes: slid back inside the picture, then stepped off
 * anything already sitting where it wanted to be.
 *
 * The alternative is every artifact placing every label itself, which means
 * every artifact placing most of them and forgetting the rest: a vector that
 * reaches the right-hand edge of the panel is exactly when its number matters
 * and exactly when the number is off screen. Slid rather than dropped, because
 * a label that vanishes at the edge reads as a quantity that stopped existing.
 *
 * A label too wide for the frame keeps its left edge — clipped text can still
 * be read from the start, and a run of digits with its front cut off cannot.
 */
function place(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  span: number,
  align: CanvasTextAlign
) {
  const box = frame(ctx)
  if (!box) return { x, y, left: x }

  // How much of the label sits to the left of the anchor, which is the whole
  // difference between the three alignments.
  const behind =
    align === "center"
      ? span / 2
      : align === "right" || align === "end"
        ? span
        : 0

  const first = box.left + FRAME_MARGIN
  const last = Math.max(first, box.right - FRAME_MARGIN - span)
  const left = Math.min(Math.max(x - behind, first), last)

  // Half a line, since the baseline is centred on `y`.
  const line = TAG_SIZE / 2
  const inside = Math.min(
    Math.max(y, box.top + FRAME_MARGIN + line),
    box.bottom - FRAME_MARGIN - line
  )
  const clear = stepOff(ctx, left, span, inside, box)

  return { x: left + behind, y: clear, left }
}

/**
 * The same line of type moved off whatever it landed on.
 *
 * Vertically, always: the legend runs the full width of a phone-width panel, so
 * sideways is not an escape from it, and a label that changed columns would
 * stop pointing at the thing it names. It goes to the nearer clear edge of what
 * it hit, and if neither edge is inside the picture it stays put — a label
 * shoved out of the frame to get out from under a pill has traded a hard read
 * for none.
 */
function stepOff(
  ctx: CanvasRenderingContext2D,
  left: number,
  span: number,
  y: number,
  box: NonNullable<ReturnType<typeof frame>>
) {
  const boxes = claimed(ctx)
  if (!boxes?.length) return y

  const line = TAG_SIZE / 2
  const blocked = boxes
    .filter(
      (other) => left < other.right + CLEARANCE && left + span > other.left - CLEARANCE
    )
    .map((other) => ({
      above: other.top - CLEARANCE - line,
      below: other.bottom + CLEARANCE + line,
    }))
  if (!blocked.length) return y

  const clear = (candidate: number) =>
    candidate >= box.top + FRAME_MARGIN + line &&
    candidate <= box.bottom - FRAME_MARGIN - line &&
    blocked.every((hit) => candidate <= hit.above || candidate >= hit.below)
  if (clear(y)) return y

  // The edges of everything in the way are the only places worth trying: the
  // nearest clear spot is always flush against one of them.
  const escapes = blocked.flatMap((hit) => [hit.above, hit.below]).filter(clear)
  if (!escapes.length) return y
  return escapes.reduce((best, candidate) =>
    Math.abs(candidate - y) < Math.abs(best - y) ? candidate : best
  )
}

const TAG_SIZE = 11
const TAG_FONT = `500 ${TAG_SIZE}px 'Inter Variable', system-ui, sans-serif`

/**
 * How wide `tag` will draw this text — what lets a label be placed by its own
 * left edge, and so lets "centred" and "aligned right" be points on one scale
 * rather than three separate cases.
 */
export function labelWidth(
  ctx: CanvasRenderingContext2D,
  text: string
): number {
  ctx.font = TAG_FONT
  return ctx.measureText(text).width
}

/** A dashed guide the eye reads as "the thing moves along here". */
export function guide(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y: number,
  x2: number,
  color: string
) {
  ink(ctx, x1, y, x2, y)

  ctx.strokeStyle = color
  ctx.lineWidth = 1
  ctx.setLineDash([4, 4])
  ctx.beginPath()
  ctx.moveTo(x1, y)
  ctx.lineTo(x2, y)
  ctx.stroke()
  ctx.setLineDash([])
}
