/**
 * The shared artifact kit.
 *
 * Deliberately small and meant to grow: when two artifacts need the same thing,
 * it belongs here rather than being written twice. This is the reuse the
 * teaching workspace always wanted and never got, made structural — artifacts
 * that build on a common kit look like one course instead of a pile of one-offs.
 *
 * It grows along two different lines, and the difference matters when you are
 * deciding where to put something:
 *
 * - **The frame and the marks** — `Figure`, `Controls`, `Canvas`, `draw`. These
 *   know nothing about any subject and never should. A course on tectonics and
 *   a course on the Treaty of Versailles both want an arrow that carries its
 *   own number; neither should be writing one.
 * - **Charts are Recharts**, through the design system's `chart` component,
 *   because a chart is elements and belongs in the DOM. The kit had a canvas
 *   plotter for a while and it was three hundred lines of worse axes. What is
 *   here is `ChartTip`, so a value read off a curve is reported in the same
 *   language a value read off a canvas figure is.
 * - **The cast** — `sprites`. Things a particular scene is *of*. This grows a
 *   piece at a time as subjects arrive, and most subjects want nothing from it.
 *
 * Reach for `bun add` when a real library is warranted; nothing here is a cage.
 */
export {
  Canvas,
  readPalette,
  type CanvasProps,
  type Clock,
  type LegendItem,
  type Palette,
  type Picture,
} from "./Canvas.tsx"
export {
  Choice,
  type ChoiceOption,
  Controls,
  Hold,
  Press,
  Readout,
  Row,
  Slider,
  type SliderProps,
  type Tone,
} from "./Controls.tsx"
export {
  arrow,
  type Box,
  dimension,
  fade,
  flow,
  guide,
  keepClear,
  type LabelAt,
  tag,
  WEIGHT,
} from "./draw.ts"
export { car, cart, crate, ground, SCALE_HEIGHT, scale } from "./sprites.ts"
export {
  CHART_TICK,
  chartAxis,
  chartCursor,
  chartGrid,
  chartSeries,
  ChartTip,
  chartYAxis,
  type ChartTipProps,
} from "./Chart.tsx"
export { Figure } from "./Figure.tsx"
export { formatNumber, split } from "./format.ts"
export { Tex } from "./Math.tsx"
export { useAnimationFrame } from "./useAnimationFrame.ts"
export { useEased } from "./useEased.ts"
export { useMotion } from "./useMotion.ts"
