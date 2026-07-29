import type { Palette } from "./Canvas.tsx"
import { ink, tag } from "./draw.ts"

/**
 * Things a scene can have in it.
 *
 * These exist for a blunt reason: a figure about a car going round a roundabout
 * should have a car in it. A dot on a circle is the diagram a textbook draws
 * once the reader already believes the point — it asks the learner to accept
 * "this dot is a car" before it has earned anything. They are drawn rather than
 * emoji so they take the theme's own ink and stay legible at the size a side
 * panel allows.
 *
 * Kept apart from `draw.ts` because the two grow for different reasons. That
 * file is the marks any figure makes — an arrow, a label, a stream, a plot —
 * and it is finished when a subject nobody has taught yet can be drawn with it.
 * This one is a cast, and it is never finished: it grows a piece at a time, as
 * subjects arrive. A course about supply curves or sonata form or the Krebs
 * cycle will want nothing in here, and that is the file working correctly, not
 * a gap in it. Add to it when a subject you are teaching needs a thing; reach
 * for `draw.ts` for everything about how that thing is drawn.
 */

/** Solid floor with hatching under it, so "resting on something" is not implied. */
export function ground(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  palette: Palette,
  /**
   * What the floor is made of, when that is part of the lesson: the same grey
   * under every run makes the surface a fact the panel holds and the picture
   * does not. `palette.ink("--material-ice")` and its neighbours are there for
   * this, and the control that sets the floor should be given the same colour.
   */
  color?: string
) {
  ink(ctx, x1 - 5, y, x2, y + 5)

  ctx.strokeStyle = color ?? palette.border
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

  // Whichever way it is pointing, it stays inside the circle it turns in.
  const reach = Math.hypot(length, width) / 2
  ink(ctx, x - reach, y - reach, x + reach, y + reach)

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
  ctx.roundRect(-length / 2, -width * 0.42, length, width * 0.84, width * 0.28)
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
  ink(ctx, x - size / 2, top, x + size / 2, baseY)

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
  ink(ctx, x - size / 2, baseY - wheel * 2 - size, x + size / 2, baseY)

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
  ink(ctx, x - width / 2, baseY - height, x + width / 2, baseY)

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
