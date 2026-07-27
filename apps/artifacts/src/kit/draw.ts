import type { Palette } from "./Canvas.tsx"

/**
 * Canvas primitives that more than one artifact needed.
 *
 * Vectors are how physics says "this much, that way", so drawing one should not
 * be twenty lines of trigonometry in every figure that has forces in it.
 *
 * The sprites below exist for a blunter reason: a figure about a car going round
 * a roundabout should have a car in it. A dot on a circle is the diagram a
 * textbook draws once the reader already believes the point — it asks the
 * learner to accept "this dot is a car" before it has earned anything. They are
 * drawn rather than emoji so they take the theme's own ink and stay legible at
 * the size a side panel allows.
 */

/** A filled arrow from one point to another, head scaled to the shaft. */
export function arrow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  width = 2
) {
  const length = Math.hypot(x2 - x1, y2 - y1)
  if (length < 1) return

  const angle = Math.atan2(y2 - y1, x2 - x1)
  const head = Math.min(9, length * 0.45)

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
  ctx.font = "500 11px 'Inter Variable', system-ui, sans-serif"
  ctx.textAlign = align
  ctx.textBaseline = "middle"
  ctx.fillText(text, x, y)
}

/** A dashed guide the eye reads as "the thing moves along here". */
export function guide(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y: number,
  x2: number,
  color: string
) {
  ctx.strokeStyle = color
  ctx.lineWidth = 1
  ctx.setLineDash([4, 4])
  ctx.beginPath()
  ctx.moveTo(x1, y)
  ctx.lineTo(x2, y)
  ctx.stroke()
  ctx.setLineDash([])
}

/** Solid floor with hatching under it, so "resting on something" is not implied. */
export function ground(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  palette: Palette
) {
  ctx.strokeStyle = palette.border
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(x1, y)
  ctx.lineTo(x2, y)
  for (let x = x1 + 6; x < x2; x += 8) {
    ctx.moveTo(x, y)
    ctx.lineTo(x - 5, y + 5)
  }
  ctx.stroke()
}

/**
 * A top-down car pointing along `heading`, centred on its own middle.
 *
 * Wheels go down first so the body sits on them, and the cabin is set back from
 * the nose — without it the shape is symmetric and you cannot tell which way it
 * is going, which is the entire thing the figure is about.
 */
export function car(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  heading: number,
  palette: Palette,
  length = 34
) {
  const width = length * 0.46

  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(heading)

  ctx.fillStyle = palette.muted
  const wheelLength = length * 0.24
  const wheelWidth = width * 0.22
  for (const along of [-length * 0.28, length * 0.28]) {
    for (const across of [-width / 2, width / 2]) {
      ctx.beginPath()
      ctx.roundRect(
        along - wheelLength / 2,
        across - wheelWidth / 2,
        wheelLength,
        wheelWidth,
        wheelWidth / 2
      )
      ctx.fill()
    }
  }

  ctx.fillStyle = palette.card
  ctx.strokeStyle = palette.foreground
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.roundRect(
    -length / 2,
    -width * 0.42,
    length,
    width * 0.84,
    width * 0.28
  )
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle = palette.border
  ctx.beginPath()
  ctx.roundRect(-length * 0.3, -width * 0.28, length * 0.4, width * 0.56, 2.5)
  ctx.fill()

  ctx.restore()
}

/** A crate resting on `baseY`, planked so it reads as an object and not a box. */
export function crate(
  ctx: CanvasRenderingContext2D,
  x: number,
  baseY: number,
  size: number,
  palette: Palette
) {
  const top = baseY - size

  ctx.fillStyle = palette.card
  ctx.strokeStyle = palette.foreground
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.roundRect(x - size / 2, top, size, size, 4)
  ctx.fill()
  ctx.stroke()

  ctx.strokeStyle = palette.border
  ctx.lineWidth = 1
  ctx.beginPath()
  for (const fraction of [1 / 3, 2 / 3]) {
    ctx.moveTo(x - size / 2 + 1, top + size * fraction)
    ctx.lineTo(x + size / 2 - 1, top + size * fraction)
  }
  ctx.stroke()
}

/** A cart on `baseY`, in whichever colour the lane it belongs to is labelled. */
export function cart(
  ctx: CanvasRenderingContext2D,
  x: number,
  baseY: number,
  size: number,
  color: string,
  palette: Palette
) {
  const wheel = Math.max(3, size * 0.16)

  ctx.fillStyle = palette.card
  ctx.strokeStyle = color
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.roundRect(x - size / 2, baseY - wheel * 2 - size, size, size, 4)
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle = color
  for (const offset of [-size * 0.28, size * 0.28]) {
    ctx.beginPath()
    ctx.arc(x + offset, baseY - wheel, wheel, 0, Math.PI * 2)
    ctx.fill()
  }
}

/** How tall a scale draws, so callers can stand things on its platform. */
export const SCALE_HEIGHT = 16

/** A bathroom scale, with whatever it is currently claiming on its display. */
export function scale(
  ctx: CanvasRenderingContext2D,
  x: number,
  baseY: number,
  width: number,
  reading: string,
  palette: Palette
) {
  const height = SCALE_HEIGHT

  ctx.fillStyle = palette.card
  ctx.strokeStyle = palette.foreground
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.roundRect(x - width / 2, baseY - height, width, height, 3)
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle = palette.border
  ctx.beginPath()
  ctx.roundRect(x - 24, baseY - height + 3.5, 48, height - 7, 2)
  ctx.fill()

  tag(ctx, reading, x, baseY - height / 2, palette.foreground, "center")
}
